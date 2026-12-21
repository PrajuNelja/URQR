package com.nelja.urqr.auth.access.propertyadmin;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.Locale;

/** Multi-hotel owner account scoped to a single {@code hotel_group}. */
@Entity
@Table(name = "property_admin")
public class PropertyAdmin {

    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "hotel_group_id", nullable = false, length = 96)
    private String hotelGroupId;

    @Column(nullable = false, length = 80, unique = true)
    private String username;

    @Column(name = "password_hash", nullable = false, length = 255)
    private String passwordHash;

    @Column(name = "full_name", length = 120)
    private String fullName;

    @Column(length = 254)
    private String email;

    @Column(nullable = false, length = 20)
    private String status;

    @Column(name = "created_by", length = 80)
    private String createdBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PropertyAdmin() { }

    public PropertyAdmin(String id, String hotelGroupId, String username, String passwordHash,
            String fullName, String email, String createdBy) {
        this.id = id;
        this.hotelGroupId = hotelGroupId;
        this.username = username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
        this.passwordHash = passwordHash;
        this.fullName = fullName == null || fullName.isBlank() ? null : fullName.trim();
        this.email = email == null || email.isBlank() ? null : email.trim().toLowerCase(Locale.ROOT);
        this.status = "ACTIVE";
        this.createdBy = createdBy;
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        if (updatedAt == null) updatedAt = now;
        if (status == null) status = "ACTIVE";
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public String getId() { return id; }
    public String getHotelGroupId() { return hotelGroupId; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public String getFullName() { return fullName; }
    public String getEmail() { return email; }
    public String getStatus() { return status; }
    public String getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public boolean isActive() { return "ACTIVE".equals(status); }

    public void setStatus(String status) { this.status = status; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }
    public void setFullName(String fullName) {
        this.fullName = fullName == null || fullName.isBlank() ? null : fullName.trim();
    }
    public void setEmail(String email) {
        this.email = email == null || email.isBlank() ? null : email.trim().toLowerCase(Locale.ROOT);
    }
}
