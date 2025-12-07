package g5.csit360.notes.service;

import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import com.fasterxml.jackson.databind.JsonNode;

import g5.csit360.notes.entity.NotesEntity;
import g5.csit360.notes.repository.NotesRepository;

@Service
public class BlockfrostSyncService {

    @Value("${blockfrost.api.key}")
    private String blockfrostKey;

    @Value("${blockfrost.base.url}")
    private String blockfrostBaseUrl;

    @Value("${app.metadata.label:674}")
    private String metadataLabel;

    @Autowired
    private NotesRepository notesRepository;

    @Autowired
    private RestTemplate restTemplate;

    private HttpHeaders makeHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.set("project_id", blockfrostKey);
        return headers;
    }

    @Scheduled(fixedDelay = 20000)
    public void checkPendingTxs() {
        List<NotesEntity> pending = notesRepository.findAll().stream()
                .filter(n -> n.getTxhash() != null && "Pending".equalsIgnoreCase(n.getStatus()))
                .toList();

        for (NotesEntity n : pending) {
            try {
                String url = String.format("%s/txs/%s", blockfrostBaseUrl, n.getTxhash());
                HttpEntity<String> ent = new HttpEntity<>(makeHeaders());
                ResponseEntity<String> resp = restTemplate.exchange(url, HttpMethod.GET, ent, String.class);
                if (resp.getStatusCode().is2xxSuccessful()) {
                    n.setStatus("Confirmed");
                    notesRepository.save(n);
                    System.out.println("[BlockfrostSyncService] Confirmed tx for note id=" + n.getId() + " txhash=" + n.getTxhash());
                }
            } catch (Exception e) {
                // If 404 or other error, keep it pending and check again later
                System.out.println("[BlockfrostSyncService] checkPendingTxs: still pending or error for tx=" + n.getTxhash());
            }
        }
    }

    // Recover notes from on-chain metadata label. This can be triggered manually.
    public void recoverFromChain() {
        try {
            String listUrl = String.format("%s/metadata/txs/labels/%s", blockfrostBaseUrl, metadataLabel);
            HttpEntity<String> ent = new HttpEntity<>(makeHeaders());
            ResponseEntity<JsonNode> listResp = restTemplate.exchange(listUrl, HttpMethod.GET, ent, JsonNode.class);
            if (!listResp.getStatusCode().is2xxSuccessful() || listResp.getBody() == null) return;

            for (JsonNode txNode : listResp.getBody()) {
                String txHash = txNode.asText();
                try {
                    String metaUrl = String.format("%s/txs/%s/metadata", blockfrostBaseUrl, txHash);
                    ResponseEntity<JsonNode> metaResp = restTemplate.exchange(metaUrl, HttpMethod.GET, ent, JsonNode.class);
                    if (!metaResp.getStatusCode().is2xxSuccessful() || metaResp.getBody() == null) continue;

                    // metadata responses are an array of objects; find our label
                    for (JsonNode m : metaResp.getBody()) {
                        if (m.has("label") && metadataLabel.equals(m.get("label").asText()) && m.has("json_metadata")) {
                            JsonNode jsonMeta = m.get("json_metadata");
                            // Expected fields: title, content_chunks or content, note_id, address
                            String title = jsonMeta.has("title") ? jsonMeta.get("title").asText() : "";
                            String noteId = jsonMeta.has("note_id") ? jsonMeta.get("note_id").asText() : null;
                            String address = jsonMeta.has("address") ? jsonMeta.get("address").asText() : null;

                            // Reconstruct content from chunks if present. Handle either
                            // a dedicated "content_chunks" array or a "content" value
                            // that may itself be an array of chunks.
                            String content = "";
                            if (jsonMeta.has("content_chunks")) {
                                for (JsonNode c : jsonMeta.get("content_chunks")) {
                                    content += c.asText();
                                }
                            } else if (jsonMeta.has("content")) {
                                JsonNode contentNode = jsonMeta.get("content");
                                if (contentNode.isArray()) {
                                    for (JsonNode c : contentNode) {
                                        content += c.asText();
                                    }
                                } else {
                                    content = contentNode.asText();
                                }
                            }

                            NotesEntity note = new NotesEntity();
                            if (noteId != null && !noteId.isBlank()) {
                                // try to parse numeric id
                                try { note.setId(Integer.parseInt(noteId)); } catch (Exception ex) {}
                            }
                            note.setTitle(title);
                            note.setContent(content);
                            note.setStatus("Confirmed");
                            note.setTxhash(txHash);
                            note.setAddress(address);
                            notesRepository.save(note);
                        }
                    }
                } catch (Exception e) {
                    // ignore and continue
                }
            }
        } catch (Exception e) {
            // ignore
        }
    }
}
