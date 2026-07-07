import { store } from '../store/index.js';

export const filesMixin = {
async uploadFile(file, onProgress = null) {
        const formData = new FormData();
        formData.append("file", file);

        const { sessionId } = store.getState();
        const uploadUrl = `/upload?session_id=${encodeURIComponent(sessionId)}`;

        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();

            if (onProgress) {
                xhr.upload.addEventListener('progress', (e) => {
                    if (e.lengthComputable) {
                        onProgress(Math.round((e.loaded / e.total) * 100));
                    }
                });
            }

            xhr.addEventListener('load', () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        resolve(JSON.parse(xhr.responseText));
                    } catch {
                        reject(new Error('Risposta non valida dal server'));
                    }
                } else {
                    reject(new Error(`Errore durante l'upload: HTTP ${xhr.status}`));
                }
            });

            xhr.addEventListener('error', () => reject(new Error('Errore di rete durante l\'upload')));
            xhr.addEventListener('abort', () => reject(new Error('Upload annullato')));

            xhr.open('POST', uploadUrl);
            xhr.send(formData);
        });
    },

async profileFile(fileId) {
        const { sessionId } = store.getState();
        const encodedFileId = encodeURIComponent(fileId);
        const resp = await fetch(
            `${this.baseUrl}/api/profile/${encodedFileId}?session_id=${encodeURIComponent(sessionId)}`
        );
        if (!resp.ok) {
            throw new Error(`Errore profilazione: HTTP ${resp.status}`);
        }
        return resp.json();
    }
};
