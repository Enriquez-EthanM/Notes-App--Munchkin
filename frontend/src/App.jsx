import { Blaze, Blockfrost, Core, WebWallet } from '@blaze-cardano/sdk';
import NoteForm from './components/NoteForm';
import NoteList from './components/NoteList';
import React, { useEffect, useMemo, useState } from 'react';
import logo from './assets/munchkin.png';
import Navbar from './components/Navbar';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import NotesPage from './pages/NotesPage';
import Dashboard from './pages/Dashboard';
import Favorites from './pages/Favorites';
import Trash from './pages/Trash';
import { getNotes, createNote as createNoteAPI, updateNote as updateNoteAPI, deleteNote as deleteNoteAPI } from './service/notesServices';
import { toggleFavorite as toggleFavoriteAPI } from './service/favoriteServices';
import { moveToTrash, moveToTrashWithTx, restoreFromTrash, permanentlyDelete, getTrashedNotes } from './service/trashServices';

function App() {
  const [notes, setNotes] = useState([]);
  const [trashedNotes, setTrashedNotes] = useState([]);
  const [editingNote, setEditingNote] = useState(null);
  const [dark, setDark] = useState(false);
  let refreshTimer = null;
  // Cardano wallet states
  const [wallets, setWallets] = useState([]);
  const [walletApi, setWalletApi] = useState(null);
  const [selectedWallet, setSelectedWallet] = useState('');
  const [walletAddress, setWalletAddress] = useState('');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState(0n);
  const provider = new Blockfrost({
      network: 'cardano-preview',
      projectId: import.meta.env.VITE_BLOCKFROST_PROJECT_ID,
    });

  const METADATA_LABEL = import.meta.env.VITE_METADATA_LABEL || '674';

  // Load notes from backend
  useEffect(() => {
    loadNotes();
    loadTrashedNotes();
  }, []);

  const loadNotes = async () => {
    try {
      const data = await getNotes();
      setNotes(data);
    } catch (error) {
      console.error('Failed to load notes:', error);
    }
  };

  const loadTrashedNotes = async () => {
    try {
      const data = await getTrashedNotes();
      setTrashedNotes(data);
    } catch (error) {
      console.error('Failed to load trashed notes:', error);
    }
  };

  const refreshNotesDebounced = () => {
  if (refreshTimer) clearTimeout(refreshTimer);

  refreshTimer = setTimeout(() => {
    loadNotes();
    loadTrashedNotes();
  }, 300); // slight delay prevents stale overwrite
};

  // Dark mode toggle
  useEffect(() => {
    if (dark) document.body.classList.add("dark");
    else document.body.classList.remove("dark");
  }, [dark]);

  // Load available Cardano wallets
  useEffect(() => {
    if(window.cardano){
      setWallets(Object.keys(window.cardano))
    }
  }, []);

  // Auto-connect to previously connected wallet on page load
  useEffect(() => {
    const savedWallet = localStorage.getItem('connectedWallet');
    if (savedWallet && window.cardano?.[savedWallet]) {
      const autoConnect = async () => {
        try {
          const api = await window.cardano[savedWallet].enable();
          setWalletApi(api);
          setSelectedWallet(savedWallet);
          
          let raw = null;
          try {
            if (api.getChangeAddress) raw = await api.getChangeAddress();
            else if (api.getUsedAddresses) {
              const used = await api.getUsedAddresses();
              raw = used && used.length > 0 ? used[0] : null;
            }
          } catch (e) {
            console.warn('Failed to read change/used address from wallet API', e);
          }
          
          const bech = normalizeAddress(raw);
          setWalletAddress(bech);
          console.log('Auto-connected to wallet:', savedWallet);
        } catch (error) {
          console.error('Auto-connect failed:', error);
          localStorage.removeItem('connectedWallet');
        }
      };
      autoConnect();
    }
  }, []);

  // Cardano wallet handlers
  const handleWalletChange = async (event) => {
    const walletName = event.target.value;
    setSelectedWallet(walletName);
  };

  const handleSubmitTransaction = async () => {
    if (walletApi && editingNote) { 
      try {
        const wallet = new WebWallet(walletApi);
        const blaze = await Blaze.from(provider, wallet);
        console.log('Blaze instance created', blaze);

        const bech32Address = Core.Address.fromBytes(Buffer.from(walletAddress, 'hex')).toBech32();
        console.log('Recipient Bech32 Address:', bech32Address);

        const tx = await blaze
          .newTransaction()
          .payLovelace(Core.Address.fromBech32(recipient), amount);
        
        const metadata = new Map();
        const label = 91975n
        const metadatumMap = new Core.MetadatumMap();

        const action = 'create_note';
        const noteContent = editingNote.content || "";
        const formattedContent = formatContent(noteContent)

        metadatumMap.insert(
          Core.Metadatum.newText("action"),
          Core.Metadatum.newText(action)
        );

        metadatumMap.insert(
          Core.Metadatum.newText("note_title"),
          Core.Metadatum.newText(editingNote.title)
        );

        metadatumMap.insert(
          Core.Metadatum.newText("note"),
          formattedContent
        );

        // is this the note id???
        metadatumMap.insert(
          Core.Metadatum.newText("note_id"),
          Core.Metadatum.newText(String(editingNote.id))
        );

        metadatumMap.insert(
          Core.Metadatum.newText("created_at"),
          Core.Metadatum.newText(new Date().toISOString())
        );

        const metadatum = Core.Metadatum.newMap(metadatumMap);
        metadata.set(BigInt(METADATA_LABEL), metadatum);
        const finalMetadata = new Core.Metadata(metadata);

        tx.setMetadata(finalMetadata);

        console.log('Metadata inserted: ', formatContent(finalMetadata || ""));

        const completedTx = await tx.complete();
        console.log('Transaction built: ', tx.toCbor());

        const signedTx = await blaze.signTransaction(tx);
        console.log('Transaction signed: ', signedTx.toCbor());

        // Submit using the Blaze provider (this may vary depending on version). This should return the tx hash.
        const txHash = await blaze.provider.postTransactionToChain(signedTx);
        console.log('Transaction submitted with hash:', txHash);
      } catch (error) {
        console.error('Error creating transaction:', error);
      } 
    }
  };

  // Helper used when creating notes: build metadata, include a payment to `recipientAddr` of `adaAmount` (in ADA),
  // send tx via Blaze+Lace, return { txHash, address }
  const sendNoteOnChain = async (note, action = 'create_note', recipientAddr, adaAmount = 0n, statusArg = 'Pending') => {
    if (!walletApi) throw new Error('Wallet not connected');

    const wallet = new WebWallet(walletApi);
    const blaze = await Blaze.from(provider, wallet);

    // If recipient not provided, try to get change/used address from connected wallet (self-transfer)
    let toAddress = recipientAddr;
    if (!toAddress) {
      try {
        if (walletApi.getChangeAddress) toAddress = await walletApi.getChangeAddress();
        else if (walletApi.getUsedAddresses) {
          const used = await walletApi.getUsedAddresses();
          toAddress = used && used.length > 0 ? used[0] : null;
        }
        toAddress = normalizeAddress(toAddress);
      } catch (e) {
        console.warn('Unable to determine recipient address from wallet, metadata-only tx may still work', e);
      }
    }

    // Build metadata map
    const metadata = new Map();
    const metadatumMap = new Core.MetadatumMap();

    metadatumMap.insert(Core.Metadatum.newText('action'), Core.Metadatum.newText(action));
    metadatumMap.insert(Core.Metadatum.newText('title'), Core.Metadatum.newText(note.title || ''));

    const formatted = formatContent(note.content || '');
    metadatumMap.insert(Core.Metadatum.newText('content'), formatted);

    // include status and created_at timestamp in metadata
    metadatumMap.insert(Core.Metadatum.newText('status'), Core.Metadatum.newText(statusArg || 'Pending'));
    metadatumMap.insert(Core.Metadatum.newText('created_at'), Core.Metadatum.newText(new Date().toISOString()));
    if (note.id) metadatumMap.insert(Core.Metadatum.newText('note_id'), Core.Metadatum.newText(String(note.id)));

    const metadatum = Core.Metadatum.newMap(metadatumMap);
    metadata.set(BigInt(METADATA_LABEL), metadatum);
    const finalMetadata = new Core.Metadata(metadata);

    // Convert ADA amount (user input) to lovelace (1 ADA = 1_000_000 lovelace)
    // Accept adaAmount as BigInt, number, or string. Default 0.
    let lovelaceAmount = 0n;
    try {
      if (typeof adaAmount === 'bigint') lovelaceAmount = adaAmount * 1000000n;
      else if (typeof adaAmount === 'number') lovelaceAmount = BigInt(Math.floor(adaAmount * 1000000));
      else if (typeof adaAmount === 'string' && adaAmount.length > 0) {
        const parsed = parseFloat(adaAmount);
        if (!isNaN(parsed)) lovelaceAmount = BigInt(Math.floor(parsed * 1000000));
      }
    } catch (e) {
      lovelaceAmount = 0n;
    }

    // Build transaction and include a payment to the recipient
    let txBuilder = blaze.newTransaction().setMetadata(finalMetadata);
    if (lovelaceAmount > 0n && toAddress) {
      txBuilder = txBuilder.payLovelace(Core.Address.fromBech32(toAddress), lovelaceAmount);
    }

    // If no output was added, it's a metadata-only transaction. Some wallets/drivers allow this.
    const tx = await txBuilder.complete();
    const signed = await blaze.signTransaction(tx);
    const txHash = await blaze.provider.postTransactionToChain(signed);

    // try to get address (bech32) from wallet API
    let address = null;
    try {
      if (walletApi.getChangeAddress) address = await walletApi.getChangeAddress();
      else if (walletApi.getUsedAddresses) {
        const used = await walletApi.getUsedAddresses();
        address = used && used.length > 0 ? used[0] : null;
      }
    } catch (e) {
      // swallow
    }

    // normalize address if necessary
    try { address = normalizeAddress(address); } catch (e) {}

    return { txHash, address };
  };

  const handleConnectWallet = async () => {
    console.log('Connecting to wallet:', window.cardano[selectedWallet]);
    if (selectedWallet && window.cardano[selectedWallet]) {
      try {
        const api = await window.cardano[selectedWallet].enable();
        setWalletApi(api);
        setSelectedWallet(selectedWallet);
        
        // Save wallet to localStorage
        localStorage.setItem('connectedWallet', selectedWallet);
        
        console.log('Connected to wallet API:', api);
        let raw = null;
        try {
          if (api.getChangeAddress) raw = await api.getChangeAddress();
          else if (api.getUsedAddresses) {
            const used = await api.getUsedAddresses();
            raw = used && used.length > 0 ? used[0] : null;
          }
        } catch (e) {
          console.warn('Failed to read change/used address from wallet API', e);
        }

        const bech = normalizeAddress(raw);
        console.log('Wallet address (bech32):', bech);
        setWalletAddress(bech);
      } catch (error) {
        console.error('Error connecting to wallet:', error);
      } 
    }
  };

  const handleDisconnectWallet = () => {
    setWalletApi(null);
    setWalletAddress('');
    setSelectedWallet('');
    localStorage.removeItem('connectedWallet');
    console.log('Wallet disconnected');
  };

  // Normalize address returned by CIP-30 wallets: accept bech32 or hex bytes and return bech32.
  function normalizeAddress(addr) {
    if (!addr) return null;
    if (typeof addr !== 'string') return null;
    if (addr.startsWith('addr') || addr.startsWith('addr_test') || addr.startsWith('Ae2')) return addr;
    const hex = addr.startsWith('0x') ? addr.slice(2) : addr;
    try {
      const bytes = Buffer.from(hex, 'hex');
      return Core.Address.fromBytes(bytes).toBech32();
    } catch (e) {
      console.warn('normalizeAddress failed, returning original', e);
      return addr;
    }
  }

  const handleRecipientChange = (event) => {
    setRecipient(event.target.value);
  }

  const handleAmountChange = (event) => {
    setAmount(BigInt(event.target.value));
  }

  // HELPER FUNCTION: FORMAT CONTENT
  // PURPOSE: CARDANO METADATA STRINGS CANNOT EXCEED 64 BYTES.
  // THIS FUNCTION CHECKS THE LENGTH. IF IT IS SHORT, IT RETURNS A SIMPLE TEXT.
  // IF IT IS LONG, IT SPLITS THE TEXT INTO CHUNKS AND RETURNS A LIST.

  const formatContent = (content) => {
    // CASE 1: SHORT STRING (FITS IN ONE CHUNK)
    // Use byte length: metadata strings are limited to 64 bytes
    const encoder = new TextEncoder();
    const bytes = encoder.encode(content || "");
    if (bytes.length <= 64) {
      return Core.Metadatum.newText(content);
    }

    // CASE 2: LONG STRING (NEEDS SPLITTING)
    // REGEX SPLITS THE STRING EVERY 64 CHARACTERS
    // Split by bytes, keeping multi-byte chars intact
    const chunks = [];
    let current = [];
    let curLen = 0;
    for (const ch of content) {
      const b = encoder.encode(ch);
      if (curLen + b.length > 64) {
        chunks.push(new TextDecoder().decode(new Uint8Array(current)));
        current = [];
        curLen = 0;
      }
      current.push(...b);
      curLen += b.length;
    }
    if (current.length > 0) chunks.push(new TextDecoder().decode(new Uint8Array(current)));
    const list = new Core.MetadatumList();
    
    chunks.forEach(chunk => list.add(Core.Metadatum.newText(chunk)));

    return Core.Metadatum.newList(list);
  };

  // Notes management functions
  const addNote = async (note) => {
    try {
      // If wallet connected, attempt to submit metadata tx first so we can attach txhash/address
      if (walletApi) {
        try {
          // Use recipient and amount from the header inputs. Amount is in ADA; sendNoteOnChain converts to lovelace.
          const result = await sendNoteOnChain(note, 'create_note', recipient || walletAddress, amount || 0n);
          console.log('sendNoteOnChain result', result);
          const payload = { ...note, txhash: result.txHash, address: result.address, status: 'Pending' };
          const newNote = await createNoteAPI(payload);
          setNotes([newNote, ...notes]);
          return;
        } catch (e) {
          console.warn('On-chain send failed, falling back to local create', e);
        }
      }

      const newNote = await createNoteAPI(note);
      setNotes([newNote, ...notes]);
    } catch (error) {
      console.error('Failed to create note:', error);
    }
  };

  const deleteNote = (id) => {
    //UI updates first without waiting for API
    setNotes(prev => prev.filter(n => n.id !== id));

    //API call sa backgrounnd and ui doesnt wait for api call to finish
    moveToTrash(id).catch(err => console.error(err));
    //ngano ga wait pa og api calls during ui update? -ethan
  };

  const confirmDelete = (id) => {
    const ok = window.confirm('Move note to Recently Deleted?');
    if (!ok) return;

    //UI update first
    setNotes(prev =>
      prev.map(n => n.id === id ? { ...n, trashed: true } : n)
    );

    if (editingNote?.id === id) setEditingNote(null);

    //async call behind ui udpate
    moveToTrash(id)
      .then(() => {
        //added debounce function to prevent stale overwrites
        refreshNotesDebounced();
      })
      .catch(err => console.error("moveToTrash failed:", err));
  };


  const purgeNote = async (id) => {
    const ok = window.confirm('Delete forever? This cannot be undone.');
    if (!ok) return;
    try {
      // If wallet connected, submit a delete_note metadata tx before permanent delete
      const note = trashedNotes.find(n => n.id === id);
      if (walletApi && note) {
        try {
          // Submit delete transaction to blockchain
          const result = await sendNoteOnChain(note, 'delete_note', walletAddress || recipient, 0n);
          console.log('Delete transaction submitted:', result.txHash);
        } catch (e) {
          console.warn('On-chain delete metadata failed, continuing with local permanent delete', e);
        }
      }
      
      // Perform permanent delete
      await permanentlyDelete(id);
      setTrashedNotes(trashedNotes.filter(n => n.id !== id));
      // Reload to ensure fresh data
      await loadTrashedNotes();
    } catch (error) {
      console.error('Failed to permanently delete:', error);
    }
  };

  const permanentDeleteWithTx = async (id) => {
    try {
      // If wallet connected, submit a delete_note metadata tx before permanent delete
      const note = notes.find(n => n.id === id);
      if (walletApi && note) {
        try {
          // Submit delete transaction to blockchain
          const result = await sendNoteOnChain(note, 'delete_note', walletAddress || recipient, 0n);
          console.log('Delete transaction submitted:', result.txHash);
        } catch (e) {
          console.warn('On-chain delete metadata failed, continuing with local permanent delete', e);
        }
      }
      
      // Perform permanent delete
      await permanentlyDelete(id);
      // Remove from both arrays and reload
      setNotes(notes.filter(n => n.id !== id));
      setTrashedNotes(trashedNotes.filter(n => n.id !== id));
      await loadNotes();
      await loadTrashedNotes();
    } catch (error) {
      console.error('Failed to permanently delete:', error);
    }
  };

const restoreNote = (id) => {
  setTrashedNotes(prev => prev.filter(n => n.id !== id));

  restoreFromTrash(id).catch(err => console.error(err));
};

  const startEditNote = (note) => {
    setEditingNote(note);
  };

  const updateNote = async (updatedNote) => {
    try {
      if (walletApi) {
        try {
          const result = await sendNoteOnChain(updatedNote, 'update_note');
          console.log('sendNoteOnChain result', result);
          const payload = { ...updatedNote, txhash: result.txHash, address: result.address, status: 'Pending' };
          const updated = await updateNoteAPI(updatedNote.id, payload);
          setNotes(notes.map((note) => note.id === updated.id ? updated : note));
          setEditingNote(null);
          return;
        } catch (e) {
          console.warn('On-chain update failed, continuing with local update', e);
        }
      }

      const updated = await updateNoteAPI(updatedNote.id, updatedNote);
      setNotes(notes.map((note) => note.id === updated.id ? updated : note));
      setEditingNote(null);
    } catch (error) {
      console.error('Failed to update note:', error);
    }
  };

  const toggleFavorite = async (id) => {
    try {
      const updated = await toggleFavoriteAPI(id);
      setNotes(notes.map(n => n.id === id ? updated : n));
      // Reload to ensure fresh data
      await loadNotes();
    } catch (error) {
      console.error('Failed to toggle favorite:', error);
    }
  };

  const counts = useMemo(() => ({
    total: notes.length,
    favorites: notes.filter(n => n.favorite).length,
    deleted: trashedNotes.length,
  }), [notes, trashedNotes]);

  return (
    <BrowserRouter>
      <div
        style={{
          minHeight: '100vh',
          width: '100vw',
          background: dark ? 'linear-gradient(135deg, #0b1220 0%, #0f172a 40%, #111827 100%)' : 'linear-gradient(135deg, #f0f3ffff 0%, #1f4ce0ff 30%, #fdf2f8 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'Segoe UI, Arial, sans-serif',
        }}
      >
        <div
          style={{
            width: '90%',
             minHeight: 600,
            background: 'rgba(255,255,255,0.9)',
            borderRadius: 28,
            boxShadow: "0 20px 60px rgba(99,102,241,0.18)",
            padding: "2rem 2rem 2.2rem 2rem",
            display: "flex",
            flexDirection: "column",
            alignItems: "stretch",
            backdropFilter: "blur(8px)",
          }}
        >
          <header
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              marginBottom: "1rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <img src={logo} alt="NoteApp Logo" style={{ width: 40, height: 40 }} />
              <h1 style={{ fontWeight: 800, fontSize: "1.8rem", color: "#6366f1", margin: 0 }}>Munchkin Notes</h1>
            </div>

            {/* CARDANO WALLET */}
            <div>
              <select value={selectedWallet} onChange={handleWalletChange} style={{
                padding: "10px 14px",
                borderRadius: "10px",
                border: "1px solid #c7d2fe",         
                background: "rgba(255,255,255,0.9)", 
                fontSize: "0.95rem",
                fontWeight: 500,
                cursor: "pointer",
                outline: "none",
                color: "#1e293b",
                boxShadow: "0 4px 10px rgba(99,102,241,0.1)",
                transition: "0.2s ease-in-out",
                appearance: "none",                
                WebkitAppearance: "none",
                MozAppearance: "none",
                paddingRight: "40px",               
                position: "relative",
              }}>
                <option value="" disabled selected>Select Wallet</option>
                {wallets.length > 0 && wallets.map((wallet) => (
                  <option key={wallet} value={wallet}>{wallet}</option>
                ))}
              </select>

              <button
                onClick={handleConnectWallet}
                disabled={!!walletApi}
                style={{
                  background: "#6366f1",
                  color: "white",
                  padding: "10px 18px",
                  border: "none",
                  borderRadius: "10px",
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: "0.95rem",
                  boxShadow: "0 4px 10px rgba(99,102,241,0.2)",
                  opacity: !!walletApi ? 0.6 : 1, 
                }}
              >
                {walletApi ? "Wallet Connected" : "Connect Wallet"}
              </button>

            </div>
          </header>
          <div style={{ width: "100%", marginBottom: "1rem" }}>
            <div style={{ width: "100%", marginBottom: 10 }}>
              <p style={{ margin: 0, fontSize: "0.95rem", color: "#475569", wordBreak: "break-all" }}>
                <strong style={{ color: "#111827", fontWeight: 700 }}>Connected Wallet:</strong>
                <span style={{ marginLeft: 8, display: "inline-block", maxWidth: 920 }}>{walletAddress || "Not connected"}</span>
              </p>
            </div>

            {/* <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
              <label style={{ display: "flex", flexDirection: "column", fontSize: "0.9rem", color: "#475569" }}>
                <span style={{ marginBottom: 6 }}>Recipient Address</span>
                <input
                  type="text"
                  placeholder="Enter recipient address"
                  value={recipient}
                  onChange={handleRecipientChange}
                  style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid #c7d2fe",
                      background: "rgba(255,255,255,0.95)",
                      fontSize: "0.95rem",
                      minWidth: 320,
                      boxShadow: "0 4px 10px rgba(99,102,241,0.06)",
                      color:"#0f172a",
                    }}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", fontSize: "0.9rem", color: "#475569" }}>
                <span style={{ marginBottom: 6 }}>Amount</span>
                <input
                  type="number"
                  placeholder="Enter amount in ADA"
                  value={amount}
                  onChange={handleAmountChange}
                  style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid #c7d2fe",
                      background: "rgba(255,255,255,0.95)",
                      fontSize: "0.95rem",
                      width: 140,
                      boxShadow: "0 4px 10px rgba(99,102,241,0.06)",
                      color:"#0f172a",
                    }}
                />
              </label>

              <button
                onClick={handleSubmitTransaction}
                style={{
                  background: "#6366f1",
                  color: "white",
                  padding: "10px 18px",
                  border: "none",
                  borderRadius: "10px",
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: "0.95rem",
                  boxShadow: "0 6px 18px rgba(99,102,241,0.18)",
                  marginLeft: 4,
                }}
              >
                Send
              </button>
            </div> */}
          </div>
          <Navbar style={{ width: '90%' }} dark={dark} toggleDark={() => setDark(!dark)} />

          <main style={{ width: "100%", marginTop: "6px" }}>
            <Routes>
              <Route path="/" element={<Dashboard notes={notes} trashedNotes={trashedNotes} />} />
              <Route
                path="/notes"
                element={
                  <NotesPage
                    notes={notes}
                    addNote={addNote}
                    deleteNote={deleteNote}
                    editingNote={editingNote}
                    startEditNote={startEditNote}
                    updateNote={updateNote}
                    toggleFavorite={toggleFavorite}
                    confirmDelete={confirmDelete}
                    onPermanentDelete={permanentDeleteWithTx}
                  />
                }
              />
              <Route
                path="/favorites"
                element={
                  <Favorites
                    notes={notes}
                    deleteNote={deleteNote}
                    startEditNote={startEditNote}
                    toggleFavorite={toggleFavorite}
                  />
                }
              />
              <Route
                path="/trash"
                element={<Trash notes={trashedNotes} restoreNote={restoreNote} purgeNote={purgeNote} />}
              />
            </Routes>
          </main>

          <footer style={{ color: "#94a3b8", fontSize: "0.9rem", marginTop: "1.5rem", textAlign: "center" }}>
            &copy; {new Date().getFullYear()} Munchkin Notes. All rights reserved. Jv Gwapo
          </footer>
        </div>
      </div>
    </BrowserRouter>
  );
}

export default App;