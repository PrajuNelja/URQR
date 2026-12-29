package com.nelja.urqr.auth.access.propertyadmin;

import com.nelja.urqr.auth.access.reauth.PropertyAdminReauthentication;
import com.nelja.urqr.auth.security.HotelRlsContext;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Password confirmation for owner actions that alter billing or subscription state. */
@Service
public class PropertyAdminReauthService implements PropertyAdminReauthentication {

    private final PropertyAdminRepository admins;
    private final PasswordEncoder passwordEncoder;
    private final HotelRlsContext rls;

    public PropertyAdminReauthService(PropertyAdminRepository admins,
            PasswordEncoder passwordEncoder, HotelRlsContext rls) {
        this.admins = admins;
        this.passwordEncoder = passwordEncoder;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    @Override
    public void requirePassword(String groupId, String adminId, String password) {
        rls.bindHotelGroup(groupId);
        PropertyAdmin admin = admins.findByIdAndHotelGroupId(adminId, groupId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED,
                        "Property administrator account is unavailable"));
        if (!admin.isActive() || password == null || password.isBlank()
                || !passwordEncoder.matches(password, admin.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,
                    "Confirm your property administrator password to continue");
        }
    }
}
