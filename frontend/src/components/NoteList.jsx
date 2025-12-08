import NoteItem from "./NoteItem";
import "./css/NoteList.css";

function NoteList({ notes = [], deleteNote, startEditNote, toggleFavorite, permanentDelete, onPermanentDelete, context }) {
  // Sort notes: confirmed first, then pending, then others
  const sortedNotes = [...notes].sort((a, b) => {
    const statusA = String(a.status || '').toLowerCase();
    const statusB = String(b.status || '').toLowerCase();
    
    // Confirmed comes first (highest priority)
    if (statusA === 'confirmed') return -1;
    if (statusB === 'confirmed') return 1;
    
    // Pending comes second
    if (statusA === 'pending') return -1;
    if (statusB === 'pending') return 1;
    
    // Keep original order for same status
    return 0;
  });

  return (
    <div className="note-list">
      {sortedNotes.length === 0 ? (
        <p className="empty-message">No notes yet. Add one!</p>
      ) : (
        sortedNotes.map((note) => (
          <NoteItem
            key={note.id}
            note={note}
            deleteNote={deleteNote}
            startEditNote={startEditNote}
            toggleFavorite={toggleFavorite}
            permanentDelete={permanentDelete}
            onPermanentDelete={onPermanentDelete}
          />
        ))
      )}
    </div>
  );
}

export default NoteList;