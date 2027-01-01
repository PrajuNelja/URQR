package com.nelja.urqr.billing.inventory;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.common.access.InventoryOrderLifecycle;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Inventory reservation ledger. PostgreSQL balances are authoritative; Redis only caches recipes. */
@Service
public class InventoryService implements InventoryOrderLifecycle {
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final InventoryRecipeCache recipes;
    private final AuditService audit;
    private final OutboxWriter outbox;

    public InventoryService(JdbcTemplate jdbc, HotelRlsContext rls, InventoryRecipeCache recipes,
            AuditService audit, OutboxWriter outbox) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.recipes = recipes;
        this.audit = audit;
        this.outbox = outbox;
    }

    @Override
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public void reserveOrder(String hotelId, String orderId, String actorId) {
        rls.bindHotel(hotelId);
        List<OrderLine> lines = jdbc.query("""
                SELECT id, menu_item_id, quantity FROM order_item
                 WHERE hotel_id = ? AND order_id = ? AND kitchen_status <> 'CANCELLED'
                 ORDER BY id FOR UPDATE
                """, (rs, row) -> new OrderLine(rs.getString("id"), rs.getString("menu_item_id"),
                rs.getInt("quantity")), hotelId, orderId);
        if (lines.isEmpty()) throw missing("Order items not found");

        List<AddonSelection> selectedAddons = jdbc.query("""
                SELECT addon.order_item_id, addon.menu_item_addon_id, addon.quantity
                  FROM order_item_addon addon
                  JOIN order_item item ON item.hotel_id = addon.hotel_id AND item.id = addon.order_item_id
                 WHERE addon.hotel_id = ? AND item.order_id = ? AND addon.menu_item_addon_id IS NOT NULL
                 ORDER BY addon.order_item_id, addon.id
                """, (rs, row) -> new AddonSelection(rs.getString("order_item_id"),
                rs.getObject("menu_item_addon_id", UUID.class).toString(), rs.getInt("quantity")),
                hotelId, orderId);
        Map<String, List<AddonSelection>> addonsByItem = new HashMap<>();
        for (AddonSelection addon : selectedAddons) {
            addonsByItem.computeIfAbsent(addon.orderItemId(), ignored -> new ArrayList<>()).add(addon);
        }

        Map<String, BigDecimal> demandByIngredient = new LinkedHashMap<>();
        Map<OrderLine, Map<String, BigDecimal>> incrementsByLine = new LinkedHashMap<>();
        for (OrderLine line : lines) {
            Map<String, BigDecimal> desiredByIngredient = new LinkedHashMap<>();
            for (InventoryRecipeCache.Component component : recipes.forMenuItem(hotelId, line.menuItemId())) {
                BigDecimal demand = component.quantityPerUnit().multiply(BigDecimal.valueOf(line.quantity()));
                desiredByIngredient.merge(component.ingredientId(), demand, BigDecimal::add);
            }
            for (AddonSelection addon : addonsByItem.getOrDefault(line.id(), List.of())) {
                for (InventoryRecipeCache.Component component : recipes.forAddon(hotelId, addon.addonId())) {
                    BigDecimal demand = component.quantityPerUnit().multiply(BigDecimal.valueOf(addon.quantity()));
                    desiredByIngredient.merge(component.ingredientId(), demand, BigDecimal::add);
                }
            }

            List<Reservation> existing = reservations(hotelId, line.id(), true);
            Map<String, BigDecimal> coveredByIngredient = new HashMap<>();
            for (Reservation reservation : existing) {
                if ("RESERVED".equals(reservation.state()) || "CONSUMED".equals(reservation.state())) {
                    coveredByIngredient.merge(reservation.ingredientId(), reservation.quantity(), BigDecimal::add);
                }
            }
            java.util.Set<String> ingredients = new java.util.HashSet<>(desiredByIngredient.keySet());
            ingredients.addAll(coveredByIngredient.keySet());
            Map<String, BigDecimal> increments = new LinkedHashMap<>();
            for (String ingredientId : ingredients.stream().sorted().toList()) {
                BigDecimal desired = desiredByIngredient.getOrDefault(ingredientId, BigDecimal.ZERO);
                BigDecimal covered = coveredByIngredient.getOrDefault(ingredientId, BigDecimal.ZERO);
                if (desired.compareTo(covered) < 0) {
                    BigDecimal excess = covered.subtract(desired);
                    for (Reservation reservation : existing) {
                        if (excess.signum() <= 0) break;
                        if (!ingredientId.equals(reservation.ingredientId())
                                || !"RESERVED".equals(reservation.state())) continue;
                        BigDecimal released = excess.min(reservation.quantity());
                        reduceReservedReservation(hotelId, reservation, released, actorId,
                                "Order recipe quantity reduced");
                        excess = excess.subtract(released);
                    }
                } else if (desired.compareTo(covered) > 0) {
                    BigDecimal increment = desired.subtract(covered);
                    increments.put(ingredientId, increment);
                    demandByIngredient.merge(ingredientId, increment, BigDecimal::add);
                }
            }
            if (!increments.isEmpty()) incrementsByLine.put(line, increments);
        }
        Map<String, Balance> balances = lockBalances(hotelId, demandByIngredient.keySet());
        for (Map.Entry<String, BigDecimal> demand : demandByIngredient.entrySet()) {
            Balance balance = balances.get(demand.getKey());
            if (balance == null || balance.available().subtract(balance.reserved()).compareTo(demand.getValue()) < 0) {
                throw conflict("Insufficient ingredient stock for this order");
            }
        }
        for (Map.Entry<String, BigDecimal> demand : demandByIngredient.entrySet()) {
            jdbc.update("""
                    UPDATE inventory_balance SET reserved_quantity = reserved_quantity + ?,
                           version = version + 1, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND ingredient_id = ?
                    """, demand.getValue(), hotelId, demand.getKey());
        }
        for (Map.Entry<OrderLine, Map<String, BigDecimal>> entry : incrementsByLine.entrySet()) {
            OrderLine line = entry.getKey();
            for (Map.Entry<String, BigDecimal> component : entry.getValue().entrySet()) {
                BigDecimal quantity = component.getValue();
                jdbc.update("""
                        INSERT INTO inventory_reservation(id,hotel_id,order_item_id,ingredient_id,quantity,state)
                        VALUES (?,?,?,?,?,?)
                        """, UUID.randomUUID().toString(), hotelId, line.id(), component.getKey(), quantity, "RESERVED");
                movement(hotelId, component.getKey(), line.id(), "RESERVE", quantity,
                        "Order stock reserved", actorId);
            }
        }
        // Another dish or add-on may depend on the same last portion.
        List<String> affected = demandByIngredient.keySet().stream()
                .flatMap(id -> recipeMenuItemsForIngredient(hotelId, id).stream())
                .distinct().sorted().toList();
        refreshMenuAvailability(hotelId, affected);
    }

    @Override
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public void releaseOrder(String hotelId, String orderId, String actorId, String reason) {
        rls.bindHotel(hotelId);
        List<String> itemIds = jdbc.query("""
                SELECT id FROM order_item WHERE hotel_id = ? AND order_id = ? ORDER BY id FOR UPDATE
                """, (rs, row) -> rs.getString(1), hotelId, orderId);
        for (String itemId : itemIds) releaseOrWaste(hotelId, itemId, actorId, reason);
    }

    @Override
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public void releaseItem(String hotelId, String orderId, String itemId, String actorId, String reason) {
        rls.bindHotel(hotelId);
        requireOrderItem(hotelId, orderId, itemId);
        releaseReserved(hotelId, itemId, actorId, reason);
    }

    @Override
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public void consumeItem(String hotelId, String orderId, String itemId, String actorId) {
        rls.bindHotel(hotelId);
        requireOrderItem(hotelId, orderId, itemId);
        List<Reservation> reservations = reservations(hotelId, itemId, true);
        for (Reservation reservation : reservations) {
            if (!"RESERVED".equals(reservation.state())) continue;
            int changed = jdbc.update("""
                    UPDATE inventory_balance SET available_quantity = available_quantity - ?,
                           reserved_quantity = reserved_quantity - ?, version = version + 1,
                           updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND ingredient_id = ?
                       AND available_quantity >= ? AND reserved_quantity >= ?
                    """, reservation.quantity(), reservation.quantity(), hotelId,
                    reservation.ingredientId(), reservation.quantity(), reservation.quantity());
            if (changed != 1) throw conflict("Reserved stock changed before kitchen preparation");
            markReservation(hotelId, reservation.id(), "CONSUMED");
            movement(hotelId, reservation.ingredientId(), itemId, "CONSUME", reservation.quantity().negate(),
                    "Kitchen started preparation", actorId);
            refreshMenuAvailability(hotelId, menuItemId(hotelId, itemId));
        }
    }

    @Override
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public void consumeAddonTicket(String hotelId, String orderId, String ticketId, String actorId) {
        rls.bindHotel(hotelId);
        List<AddonTicketLine> ticketLines = jdbc.query("""
                SELECT ticket_item.order_item_id, ticket_item.menu_item_id, ticket_item.quantity
                  FROM kitchen_addon_ticket ticket
                  JOIN kitchen_addon_ticket_item ticket_item
                    ON ticket_item.hotel_id = ticket.hotel_id AND ticket_item.ticket_id = ticket.id
                  JOIN order_item item
                    ON item.hotel_id = ticket_item.hotel_id AND item.id = ticket_item.order_item_id
                 WHERE ticket.hotel_id = ? AND ticket.order_id = ? AND ticket.id = ?
                   AND item.order_id = ticket.order_id
                 ORDER BY ticket_item.order_item_id, ticket_item.id
                 FOR UPDATE OF ticket_item
                """, (rs, row) -> new AddonTicketLine(
                rs.getString("order_item_id"), rs.getString("menu_item_id"), rs.getInt("quantity")),
                hotelId, orderId, ticketId);
        if (ticketLines.isEmpty()) throw missing("Kitchen add-on ticket items not found");

        Map<ReservationKey, BigDecimal> demand = new java.util.TreeMap<>(
                java.util.Comparator.comparing(ReservationKey::orderItemId)
                        .thenComparing(ReservationKey::ingredientId));
        for (AddonTicketLine line : ticketLines) {
            BigDecimal quantity = BigDecimal.valueOf(line.quantity());
            for (InventoryRecipeCache.Component component : recipes.forMenuItem(hotelId, line.menuItemId())) {
                demand.merge(new ReservationKey(line.orderItemId(), component.ingredientId()),
                        component.quantityPerUnit().multiply(quantity), BigDecimal::add);
            }
            List<String> addonIds = jdbc.queryForList("""
                    SELECT selected.addon_id::text
                      FROM kitchen_addon_ticket_item ticket_item
                      CROSS JOIN LATERAL unnest(ticket_item.recipe_addon_ids) selected(addon_id)
                     WHERE ticket_item.hotel_id = ? AND ticket_item.ticket_id = ?
                       AND ticket_item.order_item_id = ?
                     ORDER BY selected.addon_id
                    """, String.class, hotelId, ticketId, line.orderItemId());
            for (String addonId : addonIds) {
                for (InventoryRecipeCache.Component component : recipes.forAddon(hotelId, addonId)) {
                    demand.merge(new ReservationKey(line.orderItemId(), component.ingredientId()),
                            component.quantityPerUnit().multiply(quantity), BigDecimal::add);
                }
            }
        }

        for (Map.Entry<ReservationKey, BigDecimal> entry : demand.entrySet()) {
            consumeReservedQuantity(hotelId, entry.getKey(), entry.getValue(), actorId,
                    "Kitchen add-on ticket started preparation");
        }
        for (AddonTicketLine line : ticketLines) {
            refreshMenuAvailability(hotelId, List.of(line.menuItemId()));
        }
    }

    @Override
    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public void wasteItem(String hotelId, String orderId, String itemId, String actorId, String reason) {
        rls.bindHotel(hotelId);
        requireOrderItem(hotelId, orderId, itemId);
        List<Reservation> reservations = reservations(hotelId, itemId, true);
        for (Reservation reservation : reservations) {
            if ("RESERVED".equals(reservation.state())) {
                releaseReservation(hotelId, reservation, actorId, reason);
            } else if ("CONSUMED".equals(reservation.state())) {
                markReservation(hotelId, reservation.id(), "WASTED");
                movement(hotelId, reservation.ingredientId(), itemId, "WASTE", reservation.quantity().negate(),
                        reason, actorId);
            }
        }
    }

    private void consumeReservedQuantity(String hotelId, ReservationKey key, BigDecimal required,
            String actorId, String reason) {
        if (required.signum() <= 0) return;
        List<Reservation> rows = jdbc.query("""
                SELECT id, order_item_id, ingredient_id, quantity, state
                  FROM inventory_reservation
                 WHERE hotel_id = ? AND order_item_id = ? AND ingredient_id = ? AND state = 'RESERVED'
                 ORDER BY reserved_at, id
                 FOR UPDATE
                """, (rs, row) -> new Reservation(rs.getString("id"), rs.getString("order_item_id"),
                rs.getString("ingredient_id"), rs.getBigDecimal("quantity"), rs.getString("state")),
                hotelId, key.orderItemId(), key.ingredientId());
        BigDecimal availableReserved = rows.stream().map(Reservation::quantity)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (availableReserved.compareTo(required) < 0) {
            throw conflict("Reserved stock does not cover this kitchen add-on ticket");
        }

        BigDecimal remaining = required;
        for (Reservation reservation : rows) {
            if (remaining.signum() <= 0) break;
            BigDecimal consumed = remaining.min(reservation.quantity());
            int changed = jdbc.update("""
                    UPDATE inventory_balance
                       SET available_quantity = available_quantity - ?,
                           reserved_quantity = reserved_quantity - ?,
                           version = version + 1, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND ingredient_id = ?
                       AND available_quantity >= ? AND reserved_quantity >= ?
                    """, consumed, consumed, hotelId, key.ingredientId(), consumed, consumed);
            if (changed != 1) throw conflict("Reserved stock changed before kitchen preparation");

            if (consumed.compareTo(reservation.quantity()) == 0) {
                markReservation(hotelId, reservation.id(), "CONSUMED");
            } else {
                jdbc.update("""
                        UPDATE inventory_reservation
                           SET quantity = quantity - ?
                         WHERE hotel_id = ? AND id = ? AND state = 'RESERVED'
                        """, consumed, hotelId, reservation.id());
                jdbc.update("""
                        INSERT INTO inventory_reservation
                            (id, hotel_id, order_item_id, ingredient_id, quantity, state, completed_at)
                        VALUES (?, ?, ?, ?, ?, 'CONSUMED', clock_timestamp())
                        """, UUID.randomUUID().toString(), hotelId, key.orderItemId(),
                        key.ingredientId(), consumed);
            }
            movement(hotelId, key.ingredientId(), key.orderItemId(), "CONSUME", consumed.negate(),
                    reason, actorId);
            remaining = remaining.subtract(consumed);
        }
    }

    @Transactional(readOnly = true)
    public List<IngredientView> listIngredients(String hotelId) {
        rls.bindHotel(hotelId);
        return jdbc.query("""
                SELECT i.id, i.name, i.base_unit, i.active,
                       COALESCE(b.available_quantity,0) AS available_quantity,
                       COALESCE(b.reserved_quantity,0) AS reserved_quantity
                  FROM inventory_ingredient i
                  LEFT JOIN inventory_balance b ON b.hotel_id = i.hotel_id AND b.ingredient_id = i.id
                 WHERE i.hotel_id = ? ORDER BY lower(i.name), i.id
                """, (rs, row) -> new IngredientView(rs.getString("id"), rs.getString("name"),
                rs.getString("base_unit"), rs.getBoolean("active"), rs.getBigDecimal("available_quantity"),
                rs.getBigDecimal("reserved_quantity")), hotelId);
    }

    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public IngredientView createIngredient(String hotelId, String actorId, String name, String baseUnit,
            BigDecimal initialQuantity) {
        rls.bindHotel(hotelId);
        String normalizedName = required(name, 120, "Ingredient name");
        String unit = required(baseUnit, 16, "Base unit").toUpperCase(java.util.Locale.ROOT);
        BigDecimal quantity = nonNegative(initialQuantity, "Initial quantity");
        String id = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO inventory_ingredient(id,hotel_id,name,base_unit) VALUES (?,?,?,?)",
                id, hotelId, normalizedName, unit);
        jdbc.update("INSERT INTO inventory_balance(hotel_id,ingredient_id,available_quantity) VALUES (?,?,?)",
                hotelId, id, quantity);
        if (quantity.signum() > 0) movement(hotelId, id, null, "RECEIPT", quantity, "Initial stock", actorId);
        audit.record(hotelId, actorId, "INVENTORY_INGREDIENT_CREATED", "InventoryIngredient", id, null, normalizedName);
        return new IngredientView(id, normalizedName, unit, true, quantity, BigDecimal.ZERO);
    }

    @Transactional
    @CacheEvict(cacheNames = "publicMenu", allEntries = true)
    public IngredientView adjustStock(String hotelId, String actorId, String ingredientId,
            BigDecimal delta, String reason, String idempotencyKey) {
        rls.bindHotel(hotelId);
        if (delta == null || delta.signum() == 0 || delta.scale() > 3) throw bad("Stock adjustment must be non-zero with at most 3 decimals");
        String normalizedReason = required(reason, 500, "Adjustment reason");
        String key = required(idempotencyKey, 96, "Idempotency key");
        List<MovementReplay> replay = jdbc.query("""
                SELECT ingredient_id,quantity_delta FROM inventory_movement
                 WHERE hotel_id=? AND idempotency_key=?
                """, (rs, row) -> new MovementReplay(rs.getString("ingredient_id"), rs.getBigDecimal("quantity_delta")),
                hotelId, key);
        if (!replay.isEmpty()) {
            MovementReplay prior = replay.getFirst();
            if (!ingredientId.equals(prior.ingredientId()) || delta.compareTo(prior.delta()) != 0) {
                throw conflict("Idempotency-Key was already used for another inventory adjustment");
            }
            return ingredient(hotelId, ingredientId);
        }
        List<Balance> balances = jdbc.query("""
                SELECT available_quantity, reserved_quantity FROM inventory_balance
                 WHERE hotel_id = ? AND ingredient_id = ? FOR UPDATE
                """, (rs, row) -> new Balance(rs.getBigDecimal("available_quantity"),
                rs.getBigDecimal("reserved_quantity")), hotelId, ingredientId);
        if (balances.isEmpty()) throw missing("Ingredient not found");
        Balance balance = balances.getFirst();
        BigDecimal updated = balance.available().add(delta);
        if (updated.signum() < 0 || updated.compareTo(balance.reserved()) < 0) {
            throw conflict("Adjustment cannot reduce stock below reserved quantities");
        }
        int inserted = jdbc.update("""
                INSERT INTO inventory_movement(id,hotel_id,ingredient_id,movement_type,quantity_delta,
                    reason,actor_id,idempotency_key)
                VALUES (?, ?, ?, 'ADJUSTMENT', ?, ?, ?, ?) ON CONFLICT (hotel_id,idempotency_key) DO NOTHING
                """, UUID.randomUUID().toString(), hotelId, ingredientId, delta, normalizedReason,
                actorId, key);
        if (inserted == 0) {
            List<MovementReplay> racedReplay = jdbc.query("""
                    SELECT ingredient_id, quantity_delta FROM inventory_movement
                     WHERE hotel_id = ? AND idempotency_key = ?
                    """, (rs, row) -> new MovementReplay(
                    rs.getString("ingredient_id"), rs.getBigDecimal("quantity_delta")), hotelId, key);
            if (racedReplay.isEmpty()) {
                throw conflict("Stock adjustment could not be confirmed; retry with the same Idempotency-Key");
            }
            MovementReplay prior = racedReplay.getFirst();
            if (!ingredientId.equals(prior.ingredientId()) || delta.compareTo(prior.delta()) != 0) {
                throw conflict("Idempotency-Key was already used for another inventory adjustment");
            }
            return ingredient(hotelId, ingredientId);
        }
        jdbc.update("""
                UPDATE inventory_balance SET available_quantity = ?, version = version + 1,
                       updated_at = clock_timestamp() WHERE hotel_id = ? AND ingredient_id = ?
                """, updated, hotelId, ingredientId);
        List<String> itemIds = recipeMenuItemsForIngredient(hotelId, ingredientId);
        refreshMenuAvailability(hotelId, itemIds);
        audit.record(hotelId, actorId, "INVENTORY_STOCK_ADJUSTED", "InventoryIngredient", ingredientId,
                balance.available().toPlainString(), updated.toPlainString() + ": " + normalizedReason);
        return ingredient(hotelId, ingredientId);
    }

    @Transactional
    @CacheEvict(cacheNames = {"inventoryRecipes", "publicMenu"}, allEntries = true)
    public List<RecipeLine> replaceRecipe(String hotelId, String actorId, String menuItemId, List<RecipeLine> requested) {
        rls.bindHotel(hotelId);
        if (requested == null || requested.size() > 100) throw bad("Recipe must contain at most 100 components");
        Boolean itemExists = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM menu_item WHERE hotel_id=? AND id=?)",
                Boolean.class, hotelId, menuItemId);
        if (!Boolean.TRUE.equals(itemExists)) throw missing("Menu item not found");
        Map<String, BigDecimal> components = normalizeRecipe(hotelId, requested);
        jdbc.update("UPDATE recipe_component SET active=FALSE, updated_at=clock_timestamp() WHERE hotel_id=? AND menu_item_id=? AND active=TRUE",
                hotelId, menuItemId);
        for (Map.Entry<String, BigDecimal> entry : components.entrySet()) {
            jdbc.update("""
                    INSERT INTO recipe_component(id,hotel_id,menu_item_id,ingredient_id,quantity_per_unit)
                    VALUES (?,?,?,?,?)
                    """, UUID.randomUUID().toString(), hotelId, menuItemId, entry.getKey(), entry.getValue());
        }
        refreshMenuAvailability(hotelId, List.of(menuItemId));
        audit.record(hotelId, actorId, "INVENTORY_RECIPE_UPDATED", "MenuItem", menuItemId, null,
                components.size() + " recipe components");
        return listRecipe(hotelId, menuItemId);
    }

    @Transactional(readOnly = true)
    public List<RecipeLine> listRecipe(String hotelId, String menuItemId) {
        rls.bindHotel(hotelId);
        return jdbc.query("""
                SELECT ingredient_id, quantity_per_unit FROM recipe_component
                 WHERE hotel_id=? AND menu_item_id=? AND active=TRUE ORDER BY ingredient_id
                """, (rs, row) -> new RecipeLine(rs.getString("ingredient_id"), rs.getBigDecimal("quantity_per_unit")),
                hotelId, menuItemId);
    }

    @Transactional
    @CacheEvict(cacheNames = {"inventoryRecipes", "publicMenu"}, allEntries = true)
    public List<RecipeLine> replaceAddonRecipe(String hotelId, String actorId, String addonId,
            List<RecipeLine> requested) {
        rls.bindHotel(hotelId);
        UUID id = parseAddonId(addonId);
        Boolean addonExists = jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM menu_item_addon WHERE hotel_id=? AND id=? AND active=TRUE)",
                Boolean.class, hotelId, id);
        if (!Boolean.TRUE.equals(addonExists)) throw missing("Active menu add-on not found");
        Map<String, BigDecimal> components = normalizeRecipe(hotelId, requested);
        jdbc.update("UPDATE recipe_component SET active=FALSE,updated_at=clock_timestamp() "
                + "WHERE hotel_id=? AND menu_item_addon_id=? AND active=TRUE", hotelId, id);
        for (Map.Entry<String, BigDecimal> entry : components.entrySet()) {
            jdbc.update("""
                    INSERT INTO recipe_component(id,hotel_id,menu_item_addon_id,ingredient_id,quantity_per_unit)
                    VALUES (?,?,?,?,?)
                    """, UUID.randomUUID().toString(), hotelId, id, entry.getKey(), entry.getValue());
        }
        String menuItemId = jdbc.queryForObject(
                "SELECT menu_item_id FROM menu_item_addon WHERE hotel_id=? AND id=?", String.class, hotelId, id);
        refreshMenuAvailability(hotelId, List.of(menuItemId));
        audit.record(hotelId, actorId, "INVENTORY_ADDON_RECIPE_UPDATED", "MenuItemAddon", addonId, null,
                components.size() + " recipe components");
        return listAddonRecipe(hotelId, addonId);
    }

    @Transactional(readOnly = true)
    public List<RecipeLine> listAddonRecipe(String hotelId, String addonId) {
        rls.bindHotel(hotelId);
        UUID id = parseAddonId(addonId);
        Boolean exists = jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM menu_item_addon WHERE hotel_id=? AND id=?)",
                Boolean.class, hotelId, id);
        if (!Boolean.TRUE.equals(exists)) throw missing("Menu add-on not found");
        return jdbc.query("""
                SELECT ingredient_id,quantity_per_unit FROM recipe_component
                 WHERE hotel_id=? AND menu_item_addon_id=? AND active=TRUE ORDER BY ingredient_id
                """, (rs, row) -> new RecipeLine(rs.getString("ingredient_id"), rs.getBigDecimal("quantity_per_unit")),
                hotelId, id);
    }

    private Map<String, BigDecimal> normalizeRecipe(String hotelId, List<RecipeLine> requested) {
        if (requested == null || requested.size() > 100) throw bad("Recipe must contain at most 100 components");
        Map<String, BigDecimal> components = new java.util.TreeMap<>();
        if (requested.isEmpty()) return components;
        for (RecipeLine line : requested) {
            if (line == null || line.ingredientId() == null || line.quantityPerUnit() == null
                    || line.quantityPerUnit().signum() <= 0) {
                throw bad("Recipe ingredient and positive quantity are required");
            }
        }
        Map<String, String> units = new HashMap<>();
        List<String> ingredientIds = requested.stream().map(RecipeLine::ingredientId).toList();
        jdbc.query("SELECT id,base_unit FROM inventory_ingredient WHERE hotel_id=? AND active=TRUE AND id IN ("
                + String.join(",", java.util.Collections.nCopies(ingredientIds.size(), "?")) + ") ORDER BY id",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> units.put(rs.getString(1), rs.getString(2)),
                combine(hotelId, ingredientIds).toArray());
        for (RecipeLine line : requested) {
            String base = units.get(line.ingredientId());
            if (base == null) throw bad("One or more recipe ingredients are not active in this hotel");
            if (components.putIfAbsent(line.ingredientId(), inBaseUnits(line.quantityPerUnit(), line.unit(), base)) != null) {
                throw bad("Duplicate ingredients are not allowed in a recipe");
            }
        }
        return components;
    }

    // Store exactly one unit per ingredient. Reject incompatible dimensions or a
    // conversion that would round away stock in NUMERIC(14,3).
    static BigDecimal inBaseUnits(BigDecimal quantity, String unit, String base) {
        String from = unit == null || unit.isBlank() ? base : unit.trim().toUpperCase(java.util.Locale.ROOT);
        if (!from.equals(base)) {
            List<String> scale = List.of("MG", "G", "KG");
            if ("L".equals(base) || "ML".equals(base)) scale = List.of("ML", "L");
            if (!scale.contains(from) || !scale.contains(base)) throw bad("Incompatible recipe unit for " + base);
            quantity = quantity.scaleByPowerOfTen(3 * (scale.indexOf(from) - scale.indexOf(base)));
        }
        BigDecimal exact = quantity.stripTrailingZeros();
        if (exact.signum() <= 0 || exact.scale() > 3 || exact.precision() - exact.scale() > 11)
            throw bad("Recipe quantity must fit the ingredient base unit with at most three decimals");
        return exact.setScale(3);
    }

    private static UUID parseAddonId(String addonId) {
        try {
            return UUID.fromString(addonId);
        } catch (RuntimeException invalidId) {
            throw bad("Menu add-on ID is invalid");
        }
    }

    private void releaseOrWaste(String hotelId, String itemId, String actorId, String reason) {
        List<Reservation> reservations = reservations(hotelId, itemId, true);
        for (Reservation reservation : reservations) {
            if ("RESERVED".equals(reservation.state())) releaseReservation(hotelId, reservation, actorId, reason);
            else if ("CONSUMED".equals(reservation.state())) {
                markReservation(hotelId, reservation.id(), "WASTED");
                movement(hotelId, reservation.ingredientId(), itemId, "WASTE", reservation.quantity().negate(), reason, actorId);
            }
        }
    }

    private void releaseReserved(String hotelId, String itemId, String actorId, String reason) {
        for (Reservation reservation : reservations(hotelId, itemId, true)) {
            if ("RESERVED".equals(reservation.state())) releaseReservation(hotelId, reservation, actorId, reason);
        }
    }

    private void releaseReservation(String hotelId, Reservation reservation, String actorId, String reason) {
        jdbc.update("UPDATE inventory_balance SET reserved_quantity=reserved_quantity-?, version=version+1, updated_at=clock_timestamp() WHERE hotel_id=? AND ingredient_id=?",
                reservation.quantity(), hotelId, reservation.ingredientId());
        markReservation(hotelId, reservation.id(), "RELEASED");
        movement(hotelId, reservation.ingredientId(), reservation.itemId(), "RELEASE", reservation.quantity(), reason, actorId);
        refreshMenuAvailability(hotelId, recipeMenuItemsForIngredient(hotelId, reservation.ingredientId()));
    }

    private void reduceReservedReservation(String hotelId, Reservation reservation, BigDecimal released,
            String actorId, String reason) {
        int changed = jdbc.update("""
                UPDATE inventory_balance SET reserved_quantity=reserved_quantity-?,
                       version=version+1,updated_at=clock_timestamp()
                 WHERE hotel_id=? AND ingredient_id=? AND reserved_quantity>=?
                """, released, hotelId, reservation.ingredientId(), released);
        if (changed != 1) throw conflict("Reserved stock changed while the order was being updated");
        if (released.compareTo(reservation.quantity()) == 0) {
            markReservation(hotelId, reservation.id(), "RELEASED");
        } else {
            jdbc.update("""
                    UPDATE inventory_reservation SET quantity=quantity-?
                     WHERE hotel_id=? AND id=? AND state=?
                    """, released, hotelId, reservation.id(), "RESERVED");
        }
        movement(hotelId, reservation.ingredientId(), reservation.itemId(), "RELEASE", released, reason, actorId);
        refreshMenuAvailability(hotelId, recipeMenuItemsForIngredient(hotelId, reservation.ingredientId()));
    }

    private List<Reservation> reservations(String hotelId, String itemId, boolean lock) {
        return jdbc.query("""
                SELECT id, order_item_id, ingredient_id, quantity, state FROM inventory_reservation
                 WHERE hotel_id=? AND order_item_id=? ORDER BY ingredient_id
                """ + (lock ? " FOR UPDATE" : ""), (rs, row) -> new Reservation(rs.getString("id"),
                rs.getString("order_item_id"), rs.getString("ingredient_id"), rs.getBigDecimal("quantity"),
                rs.getString("state")), hotelId, itemId);
    }

    private boolean isReserved(String hotelId, String itemId, String ingredientId) {
        Boolean reserved = jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM inventory_reservation
                 WHERE hotel_id=? AND order_item_id=? AND ingredient_id=? AND state='RESERVED')
                """, Boolean.class, hotelId, itemId, ingredientId);
        return Boolean.TRUE.equals(reserved);
    }

    private void markReservation(String hotelId, String reservationId, String state) {
        jdbc.update("UPDATE inventory_reservation SET state=?,completed_at=clock_timestamp() WHERE hotel_id=? AND id=?",
                state, hotelId, reservationId);
    }

    private Map<String, Balance> lockBalances(String hotelId, java.util.Set<String> ingredientIds) {
        Map<String, Balance> found = new HashMap<>();
        for (String id : ingredientIds.stream().sorted().toList()) {
            List<Balance> balances = jdbc.query(
                    "SELECT available_quantity,reserved_quantity FROM inventory_balance WHERE hotel_id=? AND ingredient_id=? FOR UPDATE",
                    (rs, row) -> new Balance(rs.getBigDecimal(1), rs.getBigDecimal(2)), hotelId, id);
            if (!balances.isEmpty()) found.put(id, balances.getFirst());
        }
        return found;
    }

    private void refreshMenuAvailability(String hotelId, List<String> menuItemIds) {
        for (String itemId : menuItemIds.stream().distinct().toList()) {
            jdbc.update("""
                    UPDATE menu_item item SET inventory_available = NOT EXISTS (
                        SELECT 1 FROM recipe_component recipe
                        LEFT JOIN inventory_balance balance ON balance.hotel_id=recipe.hotel_id
                             AND balance.ingredient_id=recipe.ingredient_id
                        WHERE recipe.hotel_id=item.hotel_id AND recipe.menu_item_id=item.id AND recipe.active=TRUE
                          AND (balance.ingredient_id IS NULL OR
                               balance.available_quantity - balance.reserved_quantity < recipe.quantity_per_unit)
                    ) WHERE item.hotel_id=? AND item.id=?
                    """, hotelId, itemId);
            jdbc.update("""
                    UPDATE menu_item_addon addon SET inventory_available = NOT EXISTS (
                        SELECT 1 FROM recipe_component recipe
                        LEFT JOIN inventory_balance balance ON balance.hotel_id=recipe.hotel_id
                             AND balance.ingredient_id=recipe.ingredient_id
                        WHERE recipe.hotel_id=addon.hotel_id AND recipe.menu_item_addon_id=addon.id
                          AND recipe.active=TRUE
                          AND (balance.ingredient_id IS NULL OR
                               balance.available_quantity-balance.reserved_quantity < recipe.quantity_per_unit)
                    ) WHERE addon.hotel_id=? AND addon.menu_item_id=?
                    """, hotelId, itemId);
            outbox.enqueue(hotelId, "CATALOG_UPDATED", "MenuItem", itemId,
                    Map.of("menuItemId", itemId, "inventoryChanged", true));
        }
    }

    private List<String> recipeMenuItemsForIngredient(String hotelId, String ingredientId) {
        return jdbc.query("""
                SELECT menu_item_id FROM (
                    SELECT recipe.menu_item_id
                      FROM recipe_component recipe
                     WHERE recipe.hotel_id=? AND recipe.ingredient_id=? AND recipe.active=TRUE
                       AND recipe.menu_item_id IS NOT NULL
                    UNION
                    SELECT addon.menu_item_id
                      FROM recipe_component recipe
                      JOIN menu_item_addon addon
                        ON addon.hotel_id=recipe.hotel_id AND addon.id=recipe.menu_item_addon_id
                     WHERE recipe.hotel_id=? AND recipe.ingredient_id=? AND recipe.active=TRUE
                       AND recipe.menu_item_addon_id IS NOT NULL
                ) affected ORDER BY menu_item_id
                """, (rs, row) -> rs.getString(1), hotelId, ingredientId, hotelId, ingredientId);
    }

    private List<String> menuItemId(String hotelId, String itemId) {
        return jdbc.query("SELECT menu_item_id FROM order_item WHERE hotel_id=? AND id=?",
                (rs, row) -> rs.getString(1), hotelId, itemId);
    }

    private void requireOrderItem(String hotelId, String orderId, String itemId) {
        Boolean exists = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM order_item WHERE hotel_id=? AND order_id=? AND id=?)",
                Boolean.class, hotelId, orderId, itemId);
        if (!Boolean.TRUE.equals(exists)) throw missing("Order item not found");
    }

    private IngredientView ingredient(String hotelId, String id) {
        return jdbc.queryForObject("""
                SELECT i.id,i.name,i.base_unit,i.active,b.available_quantity,b.reserved_quantity
                  FROM inventory_ingredient i JOIN inventory_balance b
                    ON b.hotel_id=i.hotel_id AND b.ingredient_id=i.id
                 WHERE i.hotel_id=? AND i.id=?
                """, (rs, row) -> new IngredientView(rs.getString("id"), rs.getString("name"),
                rs.getString("base_unit"), rs.getBoolean("active"), rs.getBigDecimal("available_quantity"),
                rs.getBigDecimal("reserved_quantity")), hotelId, id);
    }

    private void movement(String hotelId, String ingredientId, String itemId, String type,
            BigDecimal delta, String reason, String actorId) {
        jdbc.update("""
                INSERT INTO inventory_movement(id,hotel_id,ingredient_id,order_item_id,movement_type,
                    quantity_delta,reason,actor_id,idempotency_key)
                VALUES (?,?,?,?,?,?,?,?,?)
                """, UUID.randomUUID().toString(), hotelId, ingredientId, itemId, type,
                delta, required(reason, 500, "Movement reason"), actorId == null ? "SYSTEM" : actorId,
                UUID.randomUUID().toString());
    }

    private static List<Object> combine(String first, List<String> rest) {
        List<Object> args = new ArrayList<>(); args.add(first); args.addAll(rest); return args;
    }
    private static String required(String value, int max, String field) {
        if (value == null || value.isBlank() || value.trim().length() > max) throw bad(field + " is required");
        return value.trim();
    }
    private static BigDecimal nonNegative(BigDecimal value, String field) {
        if (value == null || value.signum() < 0 || value.scale() > 3) throw bad(field + " must be non-negative with at most 3 decimals");
        return value;
    }
    private static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException missing(String message) { return new ResponseStatusException(HttpStatus.NOT_FOUND, message); }
    private static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }

    private record OrderLine(String id, String menuItemId, int quantity) { }
    private record AddonTicketLine(String orderItemId, String menuItemId, int quantity) { }
    private record ReservationKey(String orderItemId, String ingredientId) { }
    private record Balance(BigDecimal available, BigDecimal reserved) { }
    private record Reservation(String id, String itemId, String ingredientId, BigDecimal quantity, String state) { }
    private record AddonSelection(String orderItemId, String addonId, int quantity) { }
    private record MovementReplay(String ingredientId, BigDecimal delta) { }
    public record IngredientView(String id, String name, String baseUnit, boolean active,
            BigDecimal availableQuantity, BigDecimal reservedQuantity) { }
    public record RecipeLine(String ingredientId, BigDecimal quantityPerUnit,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String unit) {
        public RecipeLine(String ingredientId, BigDecimal quantityPerUnit) {
            this(ingredientId, quantityPerUnit, null);
        }
    }
}
