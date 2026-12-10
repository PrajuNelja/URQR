package com.nelja.urqr.billing.table;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

@Entity
@Table(name = "dining_table", uniqueConstraints = {
        @UniqueConstraint(name = "uk_dining_table_hotel_code", columnNames = {"hotel_id", "table_code"})
}, indexes = @Index(name = "ix_dining_table_hotel_active", columnList = "hotel_id,active,table_code"))
public class DiningTable {

    @Id
    @Column(length = 96)
    private String id;

    @Column(name = "hotel_id", nullable = false, length = 64)
    private String hotelId;

    @Column(name = "table_code", nullable = false, length = 32)
    private String tableCode;

    @Column(nullable = false, length = 64)
    private String label;

    @Column(name = "qr_token", nullable = false, unique = true, length = 128)
    private String qrToken;

    @Column(nullable = false)
    private boolean active = true;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected DiningTable() { }

    public DiningTable(String id, String hotelId, String tableCode, String label, String qrToken) {
        this.id = id;
        this.hotelId = hotelId;
        this.tableCode = tableCode;
        this.label = label;
        this.qrToken = qrToken;
        this.active = true;
    }

    @PrePersist
    void beforeInsert() {
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void beforeUpdate() {
        updatedAt = Instant.now();
    }

    public void setActive(boolean active) { this.active = active; }
    public void rotateQrToken(String qrToken) {
        if (qrToken == null || qrToken.isBlank()) throw new IllegalArgumentException("QR token is required");
        this.qrToken = qrToken;
    }

    public String getId() { return id; }
    public String getHotelId() { return hotelId; }
    public String getTableCode() { return tableCode; }
    public String getLabel() { return label; }
    public String getQrToken() { return qrToken; }
    public boolean isActive() { return active; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
