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
@Table(name = "dining_chair", uniqueConstraints = {
        @UniqueConstraint(name = "uk_dining_chair_hotel_code", columnNames = {"hotel_id", "chair_code"}),
        @UniqueConstraint(name = "uk_dining_chair_table_number",
                columnNames = {"hotel_id", "dining_table_id", "section_code", "chair_number"})
}, indexes = {
        @Index(name = "ix_dining_chair_waiter_active", columnList = "hotel_id,assigned_waiter_id,active,chair_code"),
        @Index(name = "ix_dining_chair_table_active", columnList = "hotel_id,dining_table_id,active,chair_code")
})
public class DiningChair {
    @Id
    @Column(length = 96)
    private String id;

    @Column(name = "hotel_id", nullable = false, length = 64)
    private String hotelId;

    @Column(name = "dining_table_id", nullable = false, length = 96)
    private String diningTableId;

    @Column(name = "chair_code", nullable = false, length = 32)
    private String chairCode;

    @Column(name = "section_code", nullable = false, length = 1)
    private String sectionCode;

    @Column(name = "chair_number", nullable = false)
    private int chairNumber;

    @Column(name = "qr_token_hash", nullable = false, unique = true, length = 64)
    private String qrTokenHash;

    @Column(name = "assigned_waiter_id", length = 96)
    private String assignedWaiterId;

    @Column(nullable = false)
    private boolean active = true;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected DiningChair() { }

    public DiningChair(String id, String hotelId, String diningTableId, String chairCode,
            String sectionCode, int chairNumber, String qrTokenHash) {
        this.id = id;
        this.hotelId = hotelId;
        this.diningTableId = diningTableId;
        this.chairCode = chairCode;
        this.sectionCode = sectionCode;
        this.chairNumber = chairNumber;
        this.qrTokenHash = qrTokenHash;
    }

    @PrePersist
    void beforeInsert() {
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void beforeUpdate() { updatedAt = Instant.now(); }

    public void assignTo(String waiterId) { assignedWaiterId = waiterId; }
    public void setActive(boolean active) { this.active = active; }
    public void rotateQrTokenHash(String hash) {
        if (hash == null || !hash.matches("[a-f0-9]{64}")) {
            throw new IllegalArgumentException("QR token hash must be a SHA-256 hex digest");
        }
        qrTokenHash = hash;
    }

    public String getId() { return id; }
    public String getHotelId() { return hotelId; }
    public String getDiningTableId() { return diningTableId; }
    public String getChairCode() { return chairCode; }
    public String getSectionCode() { return sectionCode; }
    public int getChairNumber() { return chairNumber; }
    public String getQrTokenHash() { return qrTokenHash; }
    public String getAssignedWaiterId() { return assignedWaiterId; }
    public boolean isActive() { return active; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
