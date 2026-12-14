package com.nelja.urqr.auth.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Explicit rollout switch for legacy customer-by-table ordering endpoints. */
@Component
public class TableOrderingFeature {
    private final boolean enabled;

    public TableOrderingFeature(@Value("${app.features.table-level-ordering-enabled:false}") boolean enabled) {
        this.enabled = enabled;
    }

    public boolean enabled() { return enabled; }

    public void requireEnabled() {
        if (!enabled) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Table-level ordering is currently unavailable");
        }
    }
}
