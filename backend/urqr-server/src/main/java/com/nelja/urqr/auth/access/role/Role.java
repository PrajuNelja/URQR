package com.nelja.urqr.auth.access.role;

import com.nelja.urqr.auth.hotel.Hotel;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(name = "hotel_role", uniqueConstraints = {
        @UniqueConstraint(name = "uk_role_hotel_name", columnNames = { "hotel_id", "name" }),
        @UniqueConstraint(name = "uk_role_hotel_id", columnNames = { "hotel_id", "id" })
})
public class Role {
    @Id
    @Column(length = 96)
    private String id;

    @Column(name = "hotel_id", nullable = false, length = 64)
    private String hotelId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "hotel_id", referencedColumnName = "id", insertable = false, updatable = false)
    private Hotel hotel;

    @Column(nullable = false, length = 50)
    private String name;

    protected Role() { }

    public Role(String id, String hotelId, String name) {
        if (id == null || id.isBlank() || id.length() > 96) {
            throw new IllegalArgumentException("Role id is required and must be at most 96 characters");
        }
        this.id = id.trim();
        this.hotelId = hotelId;
        rename(name);
    }

    public String getId() { return id; }
    public String getHotelId() { return hotelId; }
    public String getName() { return name; }

    public void rename(String name) {
        if (name == null || name.isBlank() || name.length() > 50) {
            throw new IllegalArgumentException("Role name is required and must be at most 50 characters");
        }
        this.name = name.trim().toUpperCase(java.util.Locale.ROOT);
    }
}
