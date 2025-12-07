package g5.csit360.notes.service;

import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import g5.csit360.notes.entity.NotesEntity;
import g5.csit360.notes.repository.NotesRepository;

@Service
public class NotesService {
    @Autowired
    NotesRepository notesRepository;

    public List<NotesEntity> getAllNotes() {
        return notesRepository.findAll().stream()
                .filter(note -> !Boolean.TRUE.equals(note.getTrashed()))
                .toList();
    }

    public List<NotesEntity> getPendingNotes() {
        return notesRepository.findAll().stream()
                .filter(n -> n.getTxhash() != null && "Pending".equalsIgnoreCase(n.getStatus()))
                .toList();
    }

    public NotesEntity getNoteById(int id) {
        return notesRepository.findById(id).orElse(null);
    }

    public NotesEntity getNoteByTitle(String title) {
        return notesRepository.findByTitle(title).orElse(null);
    }

    public NotesEntity createNote(NotesEntity note) {
        if (note.getStatus() == null) note.setStatus("Pending");
        return notesRepository.save(note);
    }

    public NotesEntity updateNote(int id, NotesEntity updatedNote) {
        return notesRepository.findById(id).map(note -> {
            note.setTitle(updatedNote.getTitle());
            note.setContent(updatedNote.getContent());
            note.setUpdatedAt(updatedNote.getUpdatedAt());
            // if a txhash was provided for this update, mark as pending so the background worker will confirm it
            if (updatedNote.getTxhash() != null) {
                note.setTxhash(updatedNote.getTxhash());
                note.setAddress(updatedNote.getAddress());
                note.setStatus("Pending");
            }
            return notesRepository.save(note);
        }).orElse(null);
    }

    public boolean deleteNote(int id) {
        return notesRepository.findById(id).map(note -> {
            // Instead of hard-delete, mark as trashed and pending (so the tx that caused deletion can be confirmed)
            note.setTrashed(true);
            note.setStatus("Pending");
            notesRepository.save(note);
            return true;
        }).orElse(false);
    }
}
