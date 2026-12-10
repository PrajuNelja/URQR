package com.nelja.urqr.auth.access.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import java.util.Locale;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinColumns;
import jakarta.persistence.ManyToOne;
import com.nelja.urqr.auth.access.role.Role;

@Entity
@Table(name = "staff_user", uniqueConstraints = {@UniqueConstraint(name="uk_user_hotel_username", columnNames={"hotel_id","username"}),@UniqueConstraint(name="uk_user_hotel_id",columnNames={"hotel_id","id"})},indexes=@jakarta.persistence.Index(name="ix_user_hotel_role_status",columnList="hotel_id,role_id,status"))
public class StaffUser {
    @Id
    @Column(length = 96)
    private String id;

    @Column(name = "hotel_id", nullable = false, length = 64)
    private String hotelId;

    @Column(nullable = false, length = 254)
    private String username;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    @Column(name="role_id", nullable=false, length = 96)
    private String roleId;

    @ManyToOne(fetch=FetchType.LAZY, optional=false)
    @JoinColumns({@JoinColumn(name="hotel_id",referencedColumnName="hotel_id",insertable=false,updatable=false),@JoinColumn(name="role_id",referencedColumnName="id",insertable=false,updatable=false)})
    private Role roleEntity;

    @Column(nullable=false, length=20)
    private String status = "ACTIVE";

    @Column(name = "kitchen_station", nullable = false, length = 32)
    private String kitchenStation = "ALL";

    @Column(name="created_at", nullable=false, updatable=false)
    private Instant createdAt;

    protected StaffUser() { }

    public StaffUser(String id, String hotelId, String roleId, String username, String passwordHash) {
        this.id=id; this.hotelId=hotelId; this.roleId=roleId; this.username=username.trim().toLowerCase(Locale.ROOT);
        this.passwordHash=passwordHash; this.status="ACTIVE"; this.createdAt=Instant.now();
    }

    public String getId() { return id; }
    public String getHotelId() { return hotelId; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public String getRoleId() { return roleId; }
    public boolean isActive() { return "ACTIVE".equals(status); }
    public String getStatus() { return status; }
    public String getKitchenStation() { return kitchenStation; }
    public Instant getCreatedAt(){return createdAt;}
    public void setStatus(String status){this.status=status;}
    public void setKitchenStation(String kitchenStation){this.kitchenStation=kitchenStation;}
    public void setRoleId(String roleId){this.roleId=roleId;}
    public void setPasswordHash(String passwordHash){this.passwordHash=passwordHash;}
}
