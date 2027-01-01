package com.nelja.urqr.auth.hotel;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.TypedQuery;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;

public class HotelSearchImpl implements HotelSearch {

    @PersistenceContext
    private EntityManager entityManager;

    @Override
    public Page<Hotel> searchHotels(String search, String status, Pageable pageable) {
        String normalizedSearch = search == null ? "" : search.trim().toLowerCase(Locale.ROOT);
        String normalizedStatus = status == null ? "" : status.trim().toUpperCase(Locale.ROOT);
        CriteriaBuilder builder = entityManager.getCriteriaBuilder();

        CriteriaQuery<Hotel> select = builder.createQuery(Hotel.class);
        Root<Hotel> hotel = select.from(Hotel.class);
        select.select(hotel).where(predicates(builder, hotel, normalizedSearch, normalizedStatus));
        List<jakarta.persistence.criteria.Order> ordering = new ArrayList<>();
        pageable.getSort().forEach(order -> {
            if (order.isAscending()) {
                ordering.add(builder.asc(hotel.get(order.getProperty())));
            } else {
                ordering.add(builder.desc(hotel.get(order.getProperty())));
            }
        });
        if (!ordering.isEmpty()) select.orderBy(ordering);

        TypedQuery<Hotel> query = entityManager.createQuery(select);
        query.setFirstResult((int) Math.min(pageable.getOffset(), Integer.MAX_VALUE));
        query.setMaxResults(pageable.getPageSize());
        List<Hotel> content = query.getResultList();

        CriteriaQuery<Long> count = builder.createQuery(Long.class);
        Root<Hotel> countHotel = count.from(Hotel.class);
        count.select(builder.count(countHotel))
                .where(predicates(builder, countHotel, normalizedSearch, normalizedStatus));
        long total = entityManager.createQuery(count).getSingleResult();
        return new PageImpl<>(content, pageable, total);
    }

    private static Predicate[] predicates(CriteriaBuilder builder, Root<Hotel> hotel,
            String search, String status) {
        List<Predicate> predicates = new ArrayList<>(2);
        if (!search.isEmpty()) {
            String pattern = "%" + search + "%";
            predicates.add(builder.or(
                    builder.like(builder.lower(hotel.get("id")), pattern),
                    builder.like(builder.lower(hotel.get("name")), pattern)));
        }
        if (!status.isEmpty()) {
            predicates.add(builder.equal(builder.upper(hotel.get("status")), status));
        }
        return predicates.toArray(Predicate[]::new);
    }
}
