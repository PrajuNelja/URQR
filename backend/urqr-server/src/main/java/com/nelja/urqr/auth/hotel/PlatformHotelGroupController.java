package com.nelja.urqr.auth.hotel;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/platform/hotel-groups")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformHotelGroupController {

    private final HotelGroupService groups;

    public PlatformHotelGroupController(HotelGroupService groups) {
        this.groups = groups;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a multi-hotel group")
    public HotelGroupDtos.GroupResponse create(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody HotelGroupDtos.CreateRequest request) {
        return groups.create(request.name(), actorId(jwt));
    }

    @GetMapping
    @Operation(summary = "List hotel groups and their hotel counts")
    public List<HotelGroupDtos.GroupResponse> list() {
        return groups.list();
    }

    @GetMapping("/{groupId}/hotels")
    @Operation(summary = "List hotels linked to a group")
    public List<HotelGroupDtos.GroupHotelResponse> hotels(@PathVariable String groupId) {
        return groups.hotels(groupId);
    }

    @PatchMapping("/{groupId}")
    @Operation(summary = "Activate or suspend a hotel group")
    public HotelGroupDtos.GroupResponse updateStatus(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String groupId, @Valid @RequestBody HotelGroupDtos.StatusRequest request) {
        return groups.updateStatus(groupId, request.status(), actorId(jwt));
    }

    @PostMapping("/{groupId}/hotels/{hotelId}")
    @Operation(summary = "Link a hotel to a group")
    public HotelGroupDtos.HotelLinkResponse link(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String groupId, @PathVariable String hotelId) {
        return groups.link(groupId, hotelId, actorId(jwt));
    }

    @DeleteMapping("/{groupId}/hotels/{hotelId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Remove a hotel from a group")
    public void unlink(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String groupId, @PathVariable String hotelId) {
        groups.unlink(groupId, hotelId, actorId(jwt));
    }

    private static String actorId(Jwt jwt) {
        String uid = jwt.getClaimAsString("uid");
        return uid == null || uid.isBlank() ? jwt.getSubject() : uid;
    }
}
