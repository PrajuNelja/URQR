package com.nelja.urqr.billing.payment;

import com.nelja.urqr.billing.order.Order;
import com.nelja.urqr.billing.order.RefundStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinColumns;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "payment",
        uniqueConstraints = @UniqueConstraint(name = "uk_payment_hotel_id", columnNames = {"hotel_id", "id"}),
        indexes = {
                @Index(name = "ix_payment_hotel_order", columnList = "hotel_id,order_id"),
                @Index(name = "ix_payment_hotel_created", columnList = "hotel_id,created_at")
        })
public class Payment {
    @Id
    @Column(length = 96)
    private String id;

    @Column(name = "hotel_id", nullable = false, length = 64)
    private String hotelId;

    @Column(name = "order_id", nullable = false, length = 96)
    private String orderId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumns({
            @JoinColumn(name = "hotel_id", referencedColumnName = "hotel_id", insertable = false, updatable = false),
            @JoinColumn(name = "order_id", referencedColumnName = "id", insertable = false, updatable = false)
    })
    private Order order;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private PaymentMethod method;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal amount;

    @Column(name = "reference_no", length = 120)
    private String referenceNo;

    @Enumerated(EnumType.STRING)
    @Column(name = "refund_status", nullable = false, length = 20)
    private RefundStatus refundStatus = RefundStatus.NONE;

    @Column(name = "refunded_at")
    private Instant refundedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected Payment() { }

    public Payment(String id, String hotelId, String orderId, PaymentMethod method,
            BigDecimal amount, String referenceNo) {
        this.id = id;
        this.hotelId = hotelId;
        this.orderId = orderId;
        this.method = method;
        this.amount = amount;
        this.referenceNo = referenceNo;
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getHotelId() { return hotelId; }
    public String getOrderId() { return orderId; }
    public PaymentMethod getMethod() { return method; }
    public BigDecimal getAmount() { return amount; }
    public String getReferenceNo() { return referenceNo; }
    public RefundStatus getRefundStatus() { return refundStatus; }
    public Instant getRefundedAt() { return refundedAt; }
    public Instant getCreatedAt() { return createdAt; }

    public void markRefunded(Instant at) {
        if (refundStatus != RefundStatus.NONE) {
            throw new IllegalStateException("Payment has already been refunded");
        }
        refundStatus = RefundStatus.REFUNDED;
        refundedAt = at;
    }
}
