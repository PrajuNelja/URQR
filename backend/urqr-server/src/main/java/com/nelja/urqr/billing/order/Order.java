package com.nelja.urqr.billing.order;

import com.nelja.urqr.auth.access.user.StaffUser;
import com.nelja.urqr.auth.hotel.Hotel;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinColumns;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import jakarta.persistence.UniqueConstraint;
import java.math.BigDecimal;
import java.time.Instant;
import jakarta.persistence.FetchType;

@Entity
@Table(name = "pos_order", uniqueConstraints = {
        @UniqueConstraint(name = "uk_order_hotel_number", columnNames = {"hotel_id", "order_number"}),
        @UniqueConstraint(name = "uk_order_hotel_id", columnNames = {"hotel_id", "id"})
}, indexes = @Index(name = "ix_order_hotel_created", columnList = "hotel_id,created_at"))
public class Order {

    @Id @Column(length=96)
    private String id;
    @Column(name = "hotel_id", nullable = false, length = 64)
    private String hotelId;
    @Column(name = "order_number", nullable = false, length = 40)
    private String orderNumber;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "hotel_id", referencedColumnName = "id", insertable = false, updatable = false)
    private Hotel hotel;
    @ManyToOne(fetch = FetchType.LAZY, optional = true)
    @JoinColumns({
            @JoinColumn(name = "hotel_id", referencedColumnName = "hotel_id", insertable = false, updatable = false),
            @JoinColumn(name = "created_by", referencedColumnName = "id", insertable = false, updatable = false)
    })
    private StaffUser creator;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 20)
    private OrderStatus status = OrderStatus.OPEN;
    @Enumerated(EnumType.STRING) @Column(name = "payment_status", nullable = false, length = 20)
    private PaymentStatus paymentStatus = PaymentStatus.UNPAID;
    @Enumerated(EnumType.STRING) @Column(name = "refund_status", nullable = false, length = 20)
    private RefundStatus refundStatus = RefundStatus.NONE;
    @Column(name = "refunded_amount", nullable = false, precision = 12, scale = 2)
    private BigDecimal refundedAmount = BigDecimal.ZERO.setScale(2);
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal subtotal = BigDecimal.ZERO.setScale(2);
    @Column(name = "discount_total", nullable = false, precision = 12, scale = 2)
    private BigDecimal discountTotal = BigDecimal.ZERO.setScale(2);
    @Column(name = "tax_total", nullable = false, precision = 12, scale = 2)
    private BigDecimal taxTotal = BigDecimal.ZERO.setScale(2);
    @Column(name = "grand_total", nullable = false, precision = 12, scale = 2)
    private BigDecimal grandTotal = BigDecimal.ZERO.setScale(2);
    @Column(name = "created_by", nullable = true, length=96)
    private String createdBy;
    @Column(name = "order_source", nullable = false, length = 24)
    private String orderSource = "POS";
    @Column(name = "table_id", length = 96)
    private String tableId;
    @Column(name = "chair_id", length = 96)
    private String chairId;
    @Column(name = "customer_name", length = 120)
    private String customerName;
    @Column(name = "customer_phone", length = 32)
    private String customerPhone;
    @Column(name = "kitchen_status", nullable = false, length = 20)
    private String kitchenStatus = "QUEUED";
    @Transient
    private String tableCode;
    @Transient
    private String chairCode;
    @Column(name = "cancel_reason", length = 500)
    private String cancelReason;
    @Column(name = "cancelled_at")
    private Instant cancelledAt;
    @Column(name = "cancelled_by", length = 96)
    private String cancelledBy;
    @Column(name = "cancelled_from_status", length = 20)
    private String cancelledFromStatus;
    @Column(name = "refund_confirmed_by", length = 96)
    private String refundConfirmedBy;
    @Column(name = "refund_confirmed_at")
    private Instant refundConfirmedAt;
    @Column(name = "vacated_at")
    private Instant vacatedAt;
    @Column(name = "write_off_amount", nullable = false, precision = 12, scale = 2)
    private BigDecimal writeOffAmount = BigDecimal.ZERO.setScale(2);
    @Column(name = "write_off_reason", length = 500)
    private String writeOffReason;
    @Column(name = "write_off_by", length = 96)
    private String writeOffBy;
    @Column(name = "write_off_at")
    private Instant writeOffAt;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Order() { }

    public Order(String id, String hotelId, String userId, String number) {
        this.id = id;
        this.hotelId = hotelId;
        createdBy = userId;
        orderNumber = number;
        createdAt = updatedAt = Instant.now();
    }

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public String getId() { return id; }
    public String getHotelId() { return hotelId; }
    public String getOrderNumber() { return orderNumber; }
    public OrderStatus getStatus() { return status; }
    public PaymentStatus getPaymentStatus() { return paymentStatus; }
    public RefundStatus getRefundStatus() { return refundStatus; }
    public BigDecimal getRefundedAmount() { return refundedAmount; }
    public BigDecimal getSubtotal() { return subtotal; }
    public BigDecimal getDiscountTotal() { return discountTotal; }
    public BigDecimal getTaxTotal() { return taxTotal; }
    public BigDecimal getGrandTotal() { return grandTotal; }
    public String getCreatedBy() { return createdBy; }
    public String getOrderSource() { return orderSource; }
    public String getTableId() { return tableId; }
    public String getTableCode() { return tableCode; }
    public String getChairId() { return chairId; }
    public String getChairCode() { return chairCode; }
    public String getCustomerName() { return customerName; }
    public void setCustomerName(String customerName) { this.customerName = customerName; }
    public String getCustomerPhone() { return customerPhone; }
    public String getKitchenStatus() { return kitchenStatus; }
    public String getCancelReason() { return cancelReason; }
    public Instant getCancelledAt() { return cancelledAt; }
    public String getCancelledBy() { return cancelledBy; }
    public String getCancelledFromStatus() { return cancelledFromStatus; }
    public String getRefundConfirmedBy() { return refundConfirmedBy; }
    public Instant getRefundConfirmedAt() { return refundConfirmedAt; }
    public Instant getVacatedAt() { return vacatedAt; }
    public BigDecimal getWriteOffAmount() { return writeOffAmount; }
    public String getWriteOffReason() { return writeOffReason; }
    public String getWriteOffBy() { return writeOffBy; }
    public Instant getWriteOffAt() { return writeOffAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void recordWriteOff(BigDecimal amount, String reason, String staffUserId, Instant at) {
        if (amount == null || amount.signum() <= 0 || amount.scale() > 2) {
            throw new IllegalArgumentException("Write-off amount must be positive with at most two decimal places");
        }
        if (reason == null || reason.isBlank()) {
            throw new IllegalArgumentException("Write-off reason is required");
        }
        this.writeOffAmount = (this.writeOffAmount == null ? BigDecimal.ZERO : this.writeOffAmount)
                .add(amount).setScale(2);
        this.writeOffReason = reason.trim();
        this.writeOffBy = staffUserId;
        this.writeOffAt = at == null ? Instant.now() : at;
        this.updatedAt = this.writeOffAt;
    }

    public void setTotals(BigDecimal subtotal, BigDecimal discount, BigDecimal tax, BigDecimal total) {
        this.subtotal = subtotal.setScale(2);
        discountTotal = discount.setScale(2);
        taxTotal = tax.setScale(2);
        grandTotal = total.setScale(2);
        updatedAt = Instant.now();
    }

    public void setPaymentStatus(PaymentStatus status) { paymentStatus = status; }

    public void setKitchenStatus(String status) {
        kitchenStatus = status;
        updatedAt = Instant.now();
    }

    void setDiningTable(String tableId, String tableCode) {
        this.tableId = tableId;
        this.tableCode = tableCode;
    }

    void setDiningChair(String chairId, String chairCode) {
        this.chairId = chairId;
        this.chairCode = chairCode;
    }

    public void recordCancellation(String userId, String previousStatus) {
        cancelledBy = userId;
        cancelledFromStatus = previousStatus;
    }

    void setOrderSource(String orderSource) { this.orderSource = orderSource; }

    public void complete() {
        if (status != OrderStatus.OPEN) throw new IllegalStateException("Only open orders can be completed");
        status = OrderStatus.COMPLETED;
        updatedAt = Instant.now();
    }

    public void cancel(String reason) {
        if (status != OrderStatus.OPEN) throw new IllegalStateException("Only open orders can be cancelled");
        cancel(reason, BigDecimal.ZERO.setScale(2), null, Instant.now());
    }

    public void cancel(String reason, BigDecimal refundAmount, String confirmedBy) {
        cancel(reason, refundAmount, confirmedBy, Instant.now());
    }

    public void cancel(String reason, BigDecimal refundAmount, String confirmedBy, Instant at) {
        if (status != OrderStatus.OPEN && status != OrderStatus.COMPLETED) {
            throw new IllegalStateException("Only open or completed orders can be cancelled");
        }
        if (reason == null || reason.isBlank()) throw new IllegalArgumentException("Cancellation reason is required");
        if (refundAmount == null || refundAmount.signum() < 0 || refundAmount.scale() > 2) {
            throw new IllegalArgumentException("Refund amount must be non-negative with at most two decimal places");
        }
        if (refundAmount.signum() > 0 && (confirmedBy == null || confirmedBy.isBlank())) {
            throw new IllegalArgumentException("Manager refund confirmation is required");
        }
        if (refundAmount.signum() == 0 && confirmedBy != null) {
            throw new IllegalArgumentException("Refund confirmation is not valid when no payment was recorded");
        }
        status = OrderStatus.CANCELLED;
        cancelReason = reason.trim();
        cancelledAt = at;
        if (refundAmount.signum() > 0) {
            refundStatus = RefundStatus.REFUNDED;
            refundedAmount = refundAmount.setScale(2);
            refundConfirmedBy = confirmedBy;
            refundConfirmedAt = at;
        }
        updatedAt = at;
    }
}
