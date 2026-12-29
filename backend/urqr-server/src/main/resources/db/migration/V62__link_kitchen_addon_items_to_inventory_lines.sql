-- Preserve the order-line and modifier recipe needed to consume stock for each later kitchen round.
ALTER TABLE kitchen_addon_ticket_item
    ADD COLUMN order_item_id VARCHAR(96),
    ADD COLUMN recipe_addon_ids UUID[] NOT NULL DEFAULT '{}'::uuid[];

UPDATE kitchen_addon_ticket_item ticket_item
   SET order_item_id = (
           SELECT item.id
             FROM kitchen_addon_ticket ticket
             JOIN order_item item
               ON item.hotel_id = ticket.hotel_id AND item.order_id = ticket.order_id
              AND item.menu_item_id = ticket_item.menu_item_id
            WHERE ticket.hotel_id = ticket_item.hotel_id
              AND ticket.id = ticket_item.ticket_id
            ORDER BY item.id
            LIMIT 1
       ),
       recipe_addon_ids = COALESCE((
           SELECT array_agg(addon.menu_item_addon_id ORDER BY addon.menu_item_addon_id)
             FROM order_item_addon addon
            WHERE addon.hotel_id = ticket_item.hotel_id
              AND addon.order_item_id = (
                  SELECT item.id
                    FROM kitchen_addon_ticket ticket
                    JOIN order_item item
                      ON item.hotel_id = ticket.hotel_id AND item.order_id = ticket.order_id
                     AND item.menu_item_id = ticket_item.menu_item_id
                   WHERE ticket.hotel_id = ticket_item.hotel_id
                     AND ticket.id = ticket_item.ticket_id
                   ORDER BY item.id
                   LIMIT 1
              )
              AND addon.menu_item_addon_id IS NOT NULL
       ), '{}'::uuid[])
 WHERE EXISTS (
           SELECT 1
             FROM kitchen_addon_ticket ticket
             JOIN order_item item
               ON item.hotel_id = ticket.hotel_id AND item.order_id = ticket.order_id
              AND item.menu_item_id = ticket_item.menu_item_id
            WHERE ticket.hotel_id = ticket_item.hotel_id
              AND ticket.id = ticket_item.ticket_id
       );

ALTER TABLE kitchen_addon_ticket_item
    ADD CONSTRAINT fk_kitchen_addon_ticket_item_order_item
        FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE CASCADE;

CREATE INDEX ix_kitchen_addon_ticket_item_order_item
    ON kitchen_addon_ticket_item (hotel_id, order_item_id, ticket_id);
