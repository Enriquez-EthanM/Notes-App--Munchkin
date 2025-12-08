import "./css/NoteItem.css";

function NoteItem({ note, deleteNote, startEditNote, toggleFavorite, permanentDelete, onPermanentDelete }) {
  const handleDelete = () => {
    // Just move to trash with transaction
    deleteNote(note.id);
  };
  
  return (
    <div className="note-item">
      <div className="note-content">
        <h3 className="note-title" style={{ display: 'flex', alignItems: 'center', gap: '10px', textTransform: 'uppercase' }}>
          {note.title}
          {note && note.status && String(note.status).toLowerCase() === 'pending' ? (
            <span style={{ 
              fontSize: '0.7rem', 
              color: '#64748b',
              fontWeight: 500,
              letterSpacing: '0.3px',
              textTransform: 'uppercase',
              fontFamily: '"Segoe UI", sans-serif',
              whiteSpace: 'nowrap'
            }}>
              pending
            </span>
          ) : note && note.status && String(note.status).toLowerCase() === 'confirmed' ? (
            <span style={{ 
              fontSize: '0.7rem', 
              color: '#64748b',
              fontWeight: 500,
              letterSpacing: '0.3px',
              textTransform: 'uppercase',
              fontFamily: '"Segoe UI", sans-serif',
              whiteSpace: 'nowrap'
            }}>
              confirmed
            </span>
          ) : null}
        </h3>
        <p className="note-text">{note.content}</p>
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button className="edit-btn" onClick={() => startEditNote(note)} style={{ padding: '8px 14px', fontSize: '0.9rem' }}>
          Edit
        </button>
        <button className="fav-btn" onClick={() => toggleFavorite(note.id)} title={note.favorite ? "Unfavorite" : "Favorite"} style={{ padding: '8px 12px', fontSize: '1rem' }}>
          {note.favorite ? "★" : "☆"}
        </button>
        <button className="delete-btn" onClick={handleDelete} style={{ padding: '8px 14px', fontSize: '0.9rem' }}>
          Delete
        </button>
      </div>
    </div>
  );
}

export default NoteItem;