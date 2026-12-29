package com.nelja.urqr.kitchen;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.common.printing.KitchenPrintJobService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/kitchen/print-jobs")
@PreAuthorize("hasRole('MANAGER')")
public class KitchenPrintJobController {
    private final KitchenPrintJobService jobs;
    private final CurrentHotel currentHotel;

    public KitchenPrintJobController(KitchenPrintJobService jobs, CurrentHotel currentHotel) {
        this.jobs = jobs;
        this.currentHotel = currentHotel;
    }

    public record ClaimRequest(@NotBlank @Size(max = 64) String nodeId) { }
    public record Acknowledgement(@NotBlank @Size(max = 64) String nodeId,
            @NotBlank @Size(max = 32) String status) { }

    @PostMapping("/claim")
    public List<KitchenPrintJobService.ClaimedJob> claim(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody ClaimRequest request) {
        return jobs.claim(currentHotel.hotelId(jwt), request.nodeId());
    }

    @PostMapping("/{jobId}/ack")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void acknowledge(@AuthenticationPrincipal Jwt jwt, @PathVariable String jobId,
            @Valid @RequestBody Acknowledgement request) {
        jobs.acknowledge(currentHotel.hotelId(jwt), request.nodeId(), jobId, request.status());
    }

    @GetMapping
    public List<KitchenPrintJobService.JobSummary> list(@AuthenticationPrincipal Jwt jwt) {
        return jobs.list(currentHotel.hotelId(jwt));
    }
}
