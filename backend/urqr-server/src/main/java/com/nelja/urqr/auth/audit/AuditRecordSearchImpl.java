package com.nelja.urqr.auth.audit;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.TypedQuery;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;

public class AuditRecordSearchImpl implements AuditRecordSearch {

    @PersistenceContext
    private EntityManager entityManager;

    @Override
    public Page<AuditRecord> searchHotelRecords(String hotelId, String action, String entityType,
            Instant startAt, Instant endAt, Pageable pageable) {
        CriteriaBuilder builder = entityManager.getCriteriaBuilder();
        CriteriaQuery<AuditRecord> select = builder.createQuery(AuditRecord.class);
        Root<AuditRecord> record = select.from(AuditRecord.class);
        select.select(record)
                .where(predicates(builder, record, hotelId, action, entityType, startAt, endAt))
                .orderBy(builder.desc(record.get("createdAt")));

        TypedQuery<AuditRecord> query = entityManager.createQuery(select);
        query.setFirstResult((int) Math.min(pageable.getOffset(), Integer.MAX_VALUE));
        query.setMaxResults(pageable.getPageSize());
        List<AuditRecord> content = query.getResultList();

        CriteriaQuery<Long> count = builder.createQuery(Long.class);
        Root<AuditRecord> countRecord = count.from(AuditRecord.class);
        count.select(builder.count(countRecord))
                .where(predicates(builder, countRecord, hotelId, action, entityType, startAt, endAt));
        long total = entityManager.createQuery(count).getSingleResult();
        return new PageImpl<>(content, pageable, total);
    }

    private static Predicate[] predicates(CriteriaBuilder builder, Root<AuditRecord> record,
            String hotelId, String action, String entityType, Instant startAt, Instant endAt) {
        List<Predicate> predicates = new ArrayList<>(5);
        predicates.add(builder.equal(record.get("hotelId"), hotelId));
        if (action != null) predicates.add(builder.equal(record.get("action"), action));
        if (entityType != null) predicates.add(builder.equal(record.get("entity"), entityType));
        if (startAt != null) predicates.add(builder.greaterThanOrEqualTo(record.get("createdAt"), startAt));
        if (endAt != null) predicates.add(builder.lessThanOrEqualTo(record.get("createdAt"), endAt));
        return predicates.toArray(Predicate[]::new);
    }
}
