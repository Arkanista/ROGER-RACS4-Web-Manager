export function generateRandomAvatarUrl(seedHint = '') {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const base = String(seedHint || '').trim();
  const seed = base ? `${base}-${randomPart}` : `roger-${Date.now()}-${randomPart}`;
  return `https://api.dicebear.com/10.x/sprouts/svg?seed=${encodeURIComponent(seed)}`;
}

export function resizeAvatarImage(fileOrDataUrl, maxDim = 500, quality = 0.88) {
  return new Promise((resolve) => {
    if (!fileOrDataUrl) {
      resolve({ file: null, dataUrl: null });
      return;
    }

    const img = new Image();

    const processImage = () => {
      try {
        let { width, height } = img;
        const isSmallFile = typeof fileOrDataUrl === 'string' || !fileOrDataUrl?.size || fileOrDataUrl.size <= 150 * 1024;

        if (width <= maxDim && height <= maxDim && isSmallFile) {
          if (typeof fileOrDataUrl === 'string') {
            resolve({ file: null, dataUrl: fileOrDataUrl });
          } else {
            const reader = new FileReader();
            reader.onload = (ev) => resolve({ file: fileOrDataUrl, dataUrl: ev.target.result });
            reader.onerror = () => resolve({ file: fileOrDataUrl, dataUrl: null });
            reader.readAsDataURL(fileOrDataUrl);
          }
          return;
        }

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (typeof fileOrDataUrl === 'string') {
            resolve({ file: null, dataUrl: fileOrDataUrl });
          } else {
            resolve({ file: fileOrDataUrl, dataUrl: null });
          }
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        const rawMime = (fileOrDataUrl && fileOrDataUrl.type) || 'image/jpeg';
        const mimeType = rawMime === 'image/png' || rawMime === 'image/webp' ? rawMime : 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, quality);

        if (typeof fileOrDataUrl === 'string') {
          resolve({ file: null, dataUrl });
          return;
        }

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve({ file: fileOrDataUrl, dataUrl });
              return;
            }
            const ext = mimeType === 'image/png' ? '.png' : (mimeType === 'image/webp' ? '.webp' : '.jpg');
            const baseName = String(fileOrDataUrl.name || 'avatar').replace(/\.[^.]+$/, '');
            const resizedFile = new File([blob], `${baseName}${ext}`, { type: mimeType });
            resolve({ file: resizedFile, dataUrl });
          },
          mimeType,
          quality
        );
      } catch (err) {
        console.error('Błąd skalowania awatara:', err);
        if (typeof fileOrDataUrl === 'string') {
          resolve({ file: null, dataUrl: fileOrDataUrl });
        } else {
          resolve({ file: fileOrDataUrl, dataUrl: null });
        }
      }
    };

    let objectUrl = null;
    let revoked = false;
    const revokeObjectUrlSafe = () => {
      if (objectUrl && !revoked) {
        revoked = true;
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onload = () => {
      revokeObjectUrlSafe();
      processImage();
    };

    img.onerror = () => {
      revokeObjectUrlSafe();
      if (typeof fileOrDataUrl === 'string') {
        resolve({ file: null, dataUrl: fileOrDataUrl });
      } else {
        resolve({ file: fileOrDataUrl, dataUrl: null });
      }
    };

    if (typeof fileOrDataUrl === 'string') {
      img.src = fileOrDataUrl;
    } else {
      objectUrl = URL.createObjectURL(fileOrDataUrl);
      img.src = objectUrl;
    }
  });
}

export function getInitials(name) {
  if (!name) return 'U';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return (parts[0][0] || 'U').toUpperCase();
}

export function getAvatarColor(name) {
  if (!name) return 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)';
  const gradients = [
    'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
    'linear-gradient(135deg, #a855f7 0%, #7e22ce 100%)',
    'linear-gradient(135deg, #10b981 0%, #047857 100%)',
    'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)',
    'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
    'linear-gradient(135deg, #06b6d4 0%, #0e7490 100%)'
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return gradients[Math.abs(hash) % gradients.length];
}

export async function parseJsonResponseSafe(res, fallbackErrorMsg = 'Błąd komunikacji z serwerem') {
  const rawText = await res.text();
  if (!rawText) {
    return {};
  }
  try {
    return JSON.parse(rawText);
  } catch (_) {
    if (!res.ok) {
      throw new Error(`${fallbackErrorMsg} (kod HTTP ${res.status})`);
    }
    throw new Error(fallbackErrorMsg);
  }
}

export async function uploadAvatarImage(file, maxDim = 500) {
  if (!file) {
    throw new Error('Nie wybrano pliku obrazu.');
  }

  let finalFile = file;
  try {
    const resized = await resizeAvatarImage(file, maxDim, 0.85);
    if (resized?.file) finalFile = resized.file;
  } catch (err) {
    console.error('Błąd zmniejszania awatara:', err);
  }

  const formData = new FormData();
  formData.append('image', finalFile);

  const uploadRes = await fetch('/api/upload', {
    method: 'POST',
    credentials: 'include',
    body: formData
  });

  const uploadData = await parseJsonResponseSafe(uploadRes, 'Nie udało się przesłać zdjęcia awatara');
  if (!uploadRes.ok || !uploadData?.url) {
    throw new Error(uploadData?.error || 'Nie udało się przesłać zdjęcia awatara');
  }
  return uploadData.url;
}
