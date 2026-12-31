package ma.ensa.queueservice.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import ma.ensa.queueservice.domain.PublicQueueService;
import ma.ensa.queueservice.domain.WalkInLog;
import ma.ensa.tiko.context.Module;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.UUID;

@RestController
class AssistedArrivalController {
    private final PublicQueueService queues;
    private final WalkInLog walkIns;

    AssistedArrivalController(PublicQueueService queues, WalkInLog walkIns) {
        this.queues = queues;
        this.walkIns = walkIns;
    }

    @Module(Module.NONE)
    @GetMapping("/api/queues/walk-ins")
    List<Views.WalkIn> walkIns(@RequestParam String siteId) { return walkIns.of(siteId); }

    record Admission(@NotBlank @Size(max = 32) String queueCode, @Size(max = 80) String name, @NotNull UUID requestId) {}

    @Module(Module.NONE)
    @PostMapping("/api/queues/assisted-arrivals")
    Views.PublicTicketView admit(@Valid @RequestBody Admission admission) {
        return queues.assisted(admission.queueCode(), admission.name(), admission.requestId());
    }
}
