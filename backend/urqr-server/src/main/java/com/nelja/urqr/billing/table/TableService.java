package com.nelja.urqr.billing.table;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@Service
public class TableService {

    private final DiningTableRepository tables;
    private final HotelRlsContext rls;

    public TableService(DiningTableRepository tables, HotelRlsContext rls) {
        this.tables = tables;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    public List<TableResponse> list(String hotelId) {
        rls.bindHotel(hotelId);
        return tables.findAllByHotelIdOrderByTableCodeAsc(hotelId).stream()
                .map(TableService::response)
                .toList();
    }

    @Transactional
    public TableResponse create(String hotelId, CreateTableRequest request) {
        rls.bindHotel(hotelId);
        String tableCode = request.tableCode().trim();
        String label = request.label().trim();
        if (tables.existsByHotelIdAndTableCode(hotelId, tableCode)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A table with this code already exists");
        }

        DiningTable table = new DiningTable(UUID.randomUUID().toString(), hotelId, tableCode, label,
                UUID.randomUUID().toString());
        try {
            return response(tables.saveAndFlush(table));
        } catch (DataIntegrityViolationException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "A table with this code or QR token already exists", duplicate);
        }
    }

    @Transactional
    public TableResponse setActive(String hotelId, String id, boolean active) {
        rls.bindHotel(hotelId);
        DiningTable table = tables.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found"));
        table.setActive(active);
        return response(tables.save(table));
    }

    @Transactional
    public TableResponse rotateQr(String hotelId, String id) {
        rls.bindHotel(hotelId);
        DiningTable table = tables.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Table not found"));
        table.rotateQrToken(UUID.randomUUID().toString());
        try {
            return response(tables.saveAndFlush(table));
        } catch (DataIntegrityViolationException duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Could not rotate table QR token", duplicate);
        }
    }

    @Transactional(readOnly = true)
    public List<QrBatchItem> qrBatch(String hotelId) {
        rls.bindHotel(hotelId);
        return tables.findAllByHotelIdOrderByTableCodeAsc(hotelId).stream()
                .map(table -> new QrBatchItem(table.getTableCode(), table.getLabel(), table.getQrToken(),
                        customerPath(table)))
                .toList();
    }

    private static TableResponse response(DiningTable table) {
        String qrUrl = customerPath(table);
        return new TableResponse(table.getId(), table.getHotelId(), table.getTableCode(), table.getLabel(),
                table.isActive(), qrUrl, table.getCreatedAt(), table.getUpdatedAt());
    }

    private static String customerPath(DiningTable table) {
        return UriComponentsBuilder.fromPath("/h")
                .pathSegment(table.getHotelId(), "t", table.getTableCode())
                .queryParam("qr_token", table.getQrToken())
                .build()
                .encode(StandardCharsets.UTF_8)
                .toUriString();
    }

    public record CreateTableRequest(String tableCode, String label) { }

    public record TableResponse(String id, String hotelCode, String tableCode, String label, boolean active,
            String qrUrl, Instant createdAt, Instant updatedAt) { }
    public record QrBatchItem(String tableCode, String label, String qrToken, String customerPath) { }
}
