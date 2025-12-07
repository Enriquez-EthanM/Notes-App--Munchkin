package g5.csit360.notes.controller;

import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import g5.csit360.notes.entity.NotesEntity;
import g5.csit360.notes.service.NotesService;
import g5.csit360.notes.service.BlockfrostSyncService;

@RestController
@RequestMapping("/api/notes")
public class NotesController {
    @Autowired
    NotesService notesService;

    @Autowired
    BlockfrostSyncService blockfrostSyncService;

    @GetMapping
    public ResponseEntity<List<NotesEntity>> getAllNotes() {
        try {
            List<NotesEntity> notes = notesService.getAllNotes();
            return ResponseEntity.ok(notes); // Will be an empty list if no rows exist
        } catch (Exception e) {
            e.printStackTrace();
            return ResponseEntity.status(500).build();
        }
    }

    @GetMapping("/pending")
    public ResponseEntity<List<NotesEntity>> getPendingNotes() {
        try {
            List<NotesEntity> pending = notesService.getPendingNotes();
            return ResponseEntity.ok(pending);
        } catch (Exception e) {
            e.printStackTrace();
            return ResponseEntity.status(500).build();
        }
    }

    @GetMapping("/{id}")
    public ResponseEntity<NotesEntity> getNoteById(@PathVariable int id) {
        NotesEntity note = notesService.getNoteById(id);
        return note != null ? ResponseEntity.ok(note) : ResponseEntity.notFound().build();
    }

    @GetMapping("/title/{title}")
    public ResponseEntity<NotesEntity> getNoteByTitle(@PathVariable String title) {
        NotesEntity note = notesService.getNoteByTitle(title);
        return note != null ? ResponseEntity.ok(note) : ResponseEntity.notFound().build();
    }

    @PostMapping
    public ResponseEntity<NotesEntity> createNote(@RequestBody NotesEntity note) {
        // Expect the frontend to attach `txhash` and `address` if a Cardano transaction was submitted
        System.out.println("[NotesController] Incoming create payload txhash=" + note.getTxhash() + " address=" + note.getAddress());
        if (note.getStatus() == null) note.setStatus("Pending");
        NotesEntity createdNote = notesService.createNote(note);
        System.out.println("[NotesController] Created note id=" + (createdNote != null ? createdNote.getId() : "null") + " txhash=" + (createdNote != null ? createdNote.getTxhash() : "null"));
        return ResponseEntity.status(201).body(createdNote);
    }

    @PutMapping("/{id}")
    public ResponseEntity<NotesEntity> updateNote(@PathVariable int id, @RequestBody NotesEntity updatedNote) {
        System.out.println("[NotesController] Incoming update payload id=" + id + " txhash=" + updatedNote.getTxhash() + " address=" + updatedNote.getAddress());
        NotesEntity note = notesService.updateNote(id, updatedNote);
        System.out.println("[NotesController] Updated note id=" + (note != null ? note.getId() : "null") + " txhash=" + (note != null ? note.getTxhash() : "null"));
        return note != null ? ResponseEntity.ok(note) : ResponseEntity.notFound().build();
    }

    // Accept an optional body containing `txhash` and `address` when deleting so the tx can be tracked
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteNote(@PathVariable int id, @RequestBody(required = false) NotesEntity body) {
        // If tx info was provided, attach it to the note before marking trashed
        if (body != null && (body.getTxhash() != null || body.getAddress() != null)) {
            System.out.println("[NotesController] Delete called with txhash=" + body.getTxhash() + " address=" + body.getAddress());
            NotesEntity existing = notesService.getNoteById(id);
            if (existing == null) return ResponseEntity.notFound().build();
            existing.setTxhash(body.getTxhash());
            existing.setAddress(body.getAddress());
            existing.setStatus("Pending");
            notesService.createNote(existing);
        }

        boolean deleted = notesService.deleteNote(id);
        return deleted ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    // Recover notes from on-chain metadata label. This will scan Blockfrost for txs with the app label and
    // rehydrate local DB with confirmed notes. Uses the Blockfrost key configured in application.properties
    @PostMapping("/recover")
    public ResponseEntity<String> recoverFromChain() {
        try {
            blockfrostSyncService.recoverFromChain();
            return ResponseEntity.ok("Recover started");
        } catch (Exception e) {
            e.printStackTrace();
            return ResponseEntity.status(500).body(e.getMessage());
        }
    }
}