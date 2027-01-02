import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { authFetch } from '../utils/api.js';
import { useConfirm } from './ConfirmContext.jsx';
import {
  CloseIcon,
  CardIcon,
  RefreshIcon,
  CheckIcon,
  WarningIcon,
  TrashIcon,
  NoteIcon,
  PhoneIcon,
  UserIcon,
  HistoryIcon,
  InfoIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  ShieldIcon
} from './Icons.jsx';
import UserHistoryModal from './UserHistoryModal.jsx';

export const CARD_SERIES_PRESETS = [
  { prefix: '3c00', name: 'Seria 0x3c00 (2577...) — 69 kart (Najpopularniejsza)', count: 69 },
  { prefix: '4900', name: 'Seria 0x4900 (3135...) — 63 karty', count: 63 },
  { prefix: '4a00', name: 'Seria 0x4a00 (3178...) — 55 kart', count: 55 },
  { prefix: '7700', name: 'Seria 0x7700 (5111...) — 33 karty', count: 33 },
  { prefix: '7500', name: 'Seria 0x7500 (5025...) — 15 kart', count: 15 },
  { prefix: '2900', name: 'Seria 0x2900 (1760...) — 14 kart', count: 14 },
  { prefix: '0000', name: 'Bez prefiksu (0x0000 / 24-bit)', count: 0 },
];

// Uniwersalny parser i konwerter wszystkich formatów kart Roger / EM
export function parseAnyCard(input, prefixHex = '3c00') {
  if (!input) return { bit40: '', bit24: '', bit8_16: '', prefixHex: '' };
  const str = String(input).trim();
  if (!str) return { bit40: '', bit24: '', bit8_16: '', prefixHex: '' };

  const cleanPrefix = (prefixHex || '3c00').toLowerCase().replace('0x', '').padStart(4, '0');

  // 1. Format Wiegand "009,47587" lub "9,47587"
  if (str.includes(',')) {
    const parts = str.split(',');
    const fac = parseInt(parts[0].trim(), 10);
    const card = parseInt(parts[1].trim(), 10);
    if (!isNaN(fac) && !isNaN(card)) {
      const low24 = ((fac & 0xFF) << 16) | (card & 0xFFFF);
      const bit24 = String(low24).padStart(10, '0');
      const bit8_16 = `${String(fac).padStart(3, '0')},${String(card).padStart(5, '0')}`;
      const bit40 = BigInt('0x' + cleanPrefix + low24.toString(16).padStart(6, '0')).toString();
      return { bit40, bit24, bit8_16, prefixHex: cleanPrefix };
    }
  }

  // 2. Format numeryczny dziesiętny
  if (/^\d+$/.test(str)) {
    try {
      const val = BigInt(str);
      if (val >= 16777216n) {
        // Pełny 40-bitowy kod Roger (np. 317826357022 lub 511101745635)
        const low24 = Number(val & 0xFFFFFFn);
        const bit24 = String(low24).padStart(10, '0');
        const fac = (low24 >> 16) & 0xFF;
        const card = low24 & 0xFFFF;
        const bit8_16 = `${String(fac).padStart(3, '0')},${String(card).padStart(5, '0')}`;
        const high16 = Number((val >> 24n) & 0xFFFFn);
        const detectedPrefix = high16.toString(16).padStart(4, '0');
        return { bit40: str, bit24, bit8_16, prefixHex: detectedPrefix };
      } else {
        // Format 24-bitowy dziesiętny (do 16 777 215, np. 0001398558)
        const low24 = Number(val);
        const bit24 = String(low24).padStart(10, '0');
        const fac = (low24 >> 16) & 0xFF;
        const card = low24 & 0xFFFF;
        const bit8_16 = `${String(fac).padStart(3, '0')},${String(card).padStart(5, '0')}`;
        const bit40 = BigInt('0x' + cleanPrefix + low24.toString(16).padStart(6, '0')).toString();
        return { bit40, bit24, bit8_16, prefixHex: cleanPrefix };
      }
    } catch (e) {}
  }

  // 3. Format szesnastkowy hex (np. "3C0015571E" lub "0x3C0015571E")
  const cleanHex = str.toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]{8,14}$/i.test(cleanHex)) {
    try {
      const val = BigInt('0x' + cleanHex);
      const strDec = val.toString();
      const low24 = Number(val & 0xFFFFFFn);
      const bit24 = String(low24).padStart(10, '0');
      const fac = (low24 >> 16) & 0xFF;
      const card = low24 & 0xFFFF;
      const bit8_16 = `${String(fac).padStart(3, '0')},${String(card).padStart(5, '0')}`;
      const high16 = Number((val >> 24n) & 0xFFFFn);
      const detectedPrefix = high16.toString(16).padStart(4, '0');
      return { bit40: strDec, bit24, bit8_16, prefixHex: detectedPrefix };
    } catch (e) {}
  }

  return { bit40: str, bit24: '', bit8_16: '', prefixHex: cleanPrefix };
}

export default function UserModal({
  user: initialUser,
  groups = [],
  canDelete = true,
  canEditUsers = true,
  canUseReader = true,
  canViewHistory = true,
  canExportHistory = true,
  onClose,
  onSave,
  onSwitchUser
}) {
  const [currentUser, setCurrentUser] = useState(initialUser);

  useEffect(() => {
    setCurrentUser(initialUser);
  }, [initialUser]);

  const user = currentUser;
  const isEditing = Boolean(user && user.id !== undefined && user.id !== -1);
  const safeGroups = Array.isArray(groups) ? groups : [];

  const handleSwitchToOwner = (owner) => {
    if (!owner || !owner.id) return;
    setError(null);
    const targetUser = { id: owner.id, name: owner.name, group: owner.group };
    setCurrentUser(targetUser);
    if (onSwitchUser) {
      onSwitchUser(targetUser);
    }
  };

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    transponderCode: '',
    keyboardCode: '',
    group: safeGroups[0] || 'Bez grupy',
    active: true,
    evidence: '',
    custom1: '',
    custom2: '',
    custom3: '',
    custom4: ''
  });

  const { confirm } = useConfirm();
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);
  const [cardPrefix, setCardPrefix] = useState('3c00');
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [accessMap, setAccessMap] = useState(null);
  const [zoneReadersMap, setZoneReadersMap] = useState({});

  useEffect(() => {
    let active = true;
    authFetch('/api/access-map')
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (active && data && data.byGroup) setAccessMap(data); })
      .catch(() => {});
    authFetch('/api/zones')
      .then(r => (r.ok ? r.json() : null))
      .then(list => {
        if (!active || !Array.isArray(list)) return;
        const map = {};
        for (const z of list) {
          if (z && z.name) map[z.name] = Array.isArray(z.readers) ? z.readers : [];
        }
        setZoneReadersMap(map);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // Status dostępności i unikalności karty w systemie (na żywo)
  const [cardCheck, setCardCheck] = useState({
    checking: false,
    status: 'EMPTY', // 'EMPTY' | 'AVAILABLE' | 'TAKEN' | 'CURRENT_USER' | 'INVALID' | 'UNKNOWN'
    message: '',
    owner: null
  });

  // Stan czytnika USB Roger (RUD-2 serwer + WebHID)
  const [usbStatus, setUsbStatus] = useState(null);
  const [isReadingUsb, setIsReadingUsb] = useState(false);
  const [hidSupported, setHidSupported] = useState(false);
  const [serverReaderConnected, setServerReaderConnected] = useState(false);

  useEffect(() => {
    // Sprawdzamy dostępność WebHID API w przeglądarce
    if (typeof navigator !== 'undefined' && 'hid' in navigator) {
      setHidSupported(true);
    }

    // Sprawdź status fizycznego czytnika USB RUD-2 podłączonego do serwera Linux
    if (canUseReader) {
      authFetch('/api/reader/status')
        .then(res => res.json())
        .then(st => {
          if (st && st.connected) {
            setServerReaderConnected(true);
          }
        })
        .catch(() => {});
    }

    // Automatyczne nasłuchiwanie na odczyt karty z czytnika USB (przesłany przez SSE serwera)
    const handleUsbCard = (e) => {
      if (!canUseReader) return;
      const card = e.detail;
      if (card && card.card40) {
        setFormData(prev => ({ ...prev, transponderCode: card.card40 }));
        if (card.prefixHex) setCardPrefix(card.prefixHex);
        setUsbStatus(`✓ Odczytano z czytnika USB RUD-2: ${card.card40} (Nadruk: ${card.card24 || card.hex})`);
        setTimeout(() => setUsbStatus(null), 6000);
      }
    };

    window.addEventListener('roger_usb_card_read', handleUsbCard);
    return () => window.removeEventListener('roger_usb_card_read', handleUsbCard);
  }, [authFetch, canUseReader]);

  // Aktywne ciągłe oczekiwanie na kartę z czytnika USB (zarówno przez SSE, jak i polling /api/reader/last-card)
  const startCardScan = async () => {
    setIsReadingUsb(true);
    setUsbStatus('Zbliż kartę do czytnika Roger RUD-2 na biurku...');

    // Jeśli czytnik miał wcześniej zapamiętaną kartę, wyczyść ją i wyślij sygnał START_SCAN do agentów
    try {
      await authFetch('/api/reader/clear', { method: 'POST' });
      await authFetch('/api/reader/trigger-scan', { method: 'POST' });
    } catch (e) {}

    let cancelled = false;
    const pollStartTime = Date.now();

    const pollInterval = setInterval(async () => {
      if (cancelled) {
        clearInterval(pollInterval);
        return;
      }

      // Timeout po 30 sekundach bezczynności
      if (Date.now() - pollStartTime > 30000) {
        clearInterval(pollInterval);
        setIsReadingUsb(false);
        setUsbStatus('Przekroczono limit czasu oczekiwania na kartę (30s). Spróbuj ponownie.');
        setTimeout(() => setUsbStatus(null), 5000);
        return;
      }

      try {
        const res = await authFetch('/api/reader/last-card');
        if (res.ok) {
          const data = await res.json();
          if (data && data.lastCard && data.lastCard.card40) {
            cancelled = true;
            clearInterval(pollInterval);
            setIsReadingUsb(false);

            const card = data.lastCard;
            setFormData(prev => ({ ...prev, transponderCode: card.card40 }));
            if (card.prefixHex) setCardPrefix(card.prefixHex);
            setUsbStatus(`✓ Wczytano kartę z czytnika USB: ${card.card40} (Nadruk: ${card.card24 || card.hex})`);
            setTimeout(() => setUsbStatus(null), 6000);
          }
        }
      } catch (err) {}
    }, 400);

    // Opcjonalnie otwórz też WebHID jako równoległy kanał, jeśli przeglądarka go wspiera
    if (navigator.hid) {
      try {
        const devices = await navigator.hid.getDevices();
        let dev = devices.find(d => d.vendorId === 0x23e7);
        if (!dev) {
          const requested = await navigator.hid.requestDevice({
            filters: [{ vendorId: 0x23e7, productId: 0x0006 }]
          });
          if (requested && requested.length > 0) dev = requested[0];
        }
        if (dev && !dev.opened) {
          await dev.open();
        }
        if (dev) {
          dev.oninputreport = (event) => {
            const { data } = event;
            const bytes = [];
            for (let i = 0; i < data.byteLength; i++) bytes.push(data.getUint8(i));
            const rawChars = bytes.map(b => (b >= 32 && b <= 126) ? String.fromCharCode(b) : ' ').join('');
            const hexMatch = rawChars.match(/[0-9A-Fa-f]{10}/);
            if (hexMatch) {
              cancelled = true;
              clearInterval(pollInterval);
              setIsReadingUsb(false);
              const hex10 = hexMatch[0].toUpperCase();
              const card40 = BigInt('0x' + hex10).toString();
              const parsed = parseAnyCard(card40);
              setFormData(prev => ({ ...prev, transponderCode: card40 }));
              if (parsed && parsed.prefixHex) setCardPrefix(parsed.prefixHex);
              setUsbStatus(`✓ Wczytano kartę z czytnika USB: ${card40} (HEX: ${hex10})`);
              setTimeout(() => setUsbStatus(null), 6000);
            }
          };
        }
      } catch (e) {
        console.warn('WebHID optional channel skipped:', e.message);
      }
    }
  };

  useEffect(() => {
    if (isEditing) {
      setLoading(true);
      authFetch(`/api/users/${user.id}`)
        .then(res => res.json())
        .then(data => {
          setFormData({
            firstName: data.firstName || '',
            lastName: data.lastName || '',
            transponderCode: data.transponderCode || '',
            keyboardCode: data.keyboardCode || '',
            group: data.group || safeGroups[0] || 'Bez grupy',
            active: data.active !== false,
            evidence: data.evidence || '',
            custom1: data.custom1 || '',
            custom2: data.custom2 || '',
            custom3: data.custom3 || '',
            custom4: data.custom4 || ''
          });
          if (data.transponderCode) {
            const parsed = parseAnyCard(data.transponderCode);
            if (parsed.prefixHex) setCardPrefix(parsed.prefixHex);
          }
        })
        .catch(err => {
          setError('Nie udało się pobrać szczegółów użytkownika: ' + err.message);
        })
        .finally(() => setLoading(false));
    } else {
      const initCode = user?.transponderCode || '';
      const parsed = initCode ? parseAnyCard(initCode) : null;
      setFormData({
        firstName: user?.firstName || '',
        lastName: user?.lastName || '',
        transponderCode: initCode,
        keyboardCode: '',
        group: safeGroups[0] || 'Bez grupy',
        active: true,
        evidence: user?.evidence || '',
        custom1: user?.custom1 || '',
        custom2: user?.custom2 || '',
        custom3: user?.custom3 || '',
        custom4: user?.custom4 || ''
      });
      if (parsed && parsed.prefixHex) {
        setCardPrefix(parsed.prefixHex);
      } else {
        setCardPrefix('3c00');
      }
    }
  }, [user, isEditing]);

  // Weryfikacja unikalności karty w czasie rzeczywistym (wykrywanie zajętości)
  useEffect(() => {
    const rawCode = (formData.transponderCode || '').trim();
    if (!rawCode) {
      setCardCheck({
        checking: false,
        status: 'EMPTY',
        message: 'Brak przypisanej karty (użytkownik bez karty)',
        owner: null
      });
      return;
    }

    setCardCheck(prev => ({ ...prev, checking: true }));

    const timer = setTimeout(async () => {
      try {
        const excludeParam = (isEditing && user?.id) ? `&excludeUserId=${encodeURIComponent(user.id)}` : '';
        const res = await authFetch(`/api/cards/check-availability?card=${encodeURIComponent(rawCode)}${excludeParam}`);
        if (res.ok) {
          const data = await res.json();
          setCardCheck({
            checking: false,
            status: data.status,
            message: data.message,
            owner: data.owner,
            formats: data.formats
          });
        } else {
          setCardCheck({
            checking: false,
            status: 'UNKNOWN',
            message: 'Nie udało się zweryfikować statusu karty',
            owner: null
          });
        }
      } catch (err) {
        setCardCheck({
          checking: false,
          status: 'UNKNOWN',
          message: 'Błąd sprawdzania karty',
          owner: null
        });
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [formData.transponderCode, isEditing, user?.id, authFetch]);

  // Dynamiczne przeliczenie kodu karty przy zmianie serii/prefiksu
  const handlePrefixChange = (newPrefix) => {
    setCardPrefix(newPrefix);
    if (!formData.transponderCode) return;
    try {
      const valStr = String(formData.transponderCode).trim();
      let low24 = null;
      if (valStr.includes(',')) {
        const parts = valStr.split(',');
        const fac = parseInt(parts[0], 10);
        const card = parseInt(parts[1], 10);
        if (!isNaN(fac) && !isNaN(card)) low24 = ((fac & 0xFF) << 16) | (card & 0xFFFF);
      } else if (/^\d+$/.test(valStr)) {
        const big = BigInt(valStr);
        low24 = Number(big & 0xFFFFFFn);
      }
      if (low24 !== null) {
        const cleanPrefix = newPrefix.toLowerCase().replace('0x', '').padStart(4, '0');
        const newBit40 = BigInt('0x' + cleanPrefix + low24.toString(16).padStart(6, '0')).toString();
        setFormData(prev => ({ ...prev, transponderCode: newBit40 }));
      }
    } catch (e) {
      console.warn('Błąd przeliczania prefiksu karty:', e);
    }
  };

  // Obsługa czytnika kart Roger RUD-2 USB przez WebHID
  const handleConnectUsbReader = async () => {
    if (!navigator.hid) {
      alert('Twoja przeglądarka nie obsługuje WebHID (wymagany Chrome, Chromium, Edge, Brave lub Opera).');
      return;
    }

    try {
      setError(null);
      setUsbStatus('Wybierz czytnik "Roger EM Card Reader" w oknie przeglądarki...');
      setIsReadingUsb(true);

      const devices = await navigator.hid.requestDevice({
        filters: [{ vendorId: 0x23e7, productId: 0x0006 }]
      });

      if (!devices || devices.length === 0) {
        setUsbStatus(null);
        setIsReadingUsb(false);
        return;
      }

      const device = devices[0];
      if (!device.opened) {
        await device.open();
      }

      setUsbStatus('Czytnik Roger aktywny! Przyłóż kartę do czytnika...');

      device.oninputreport = (event) => {
        const { data } = event;
        const bytes = [];
        for (let i = 0; i < data.byteLength; i++) {
          bytes.push(data.getUint8(i));
        }

        console.log('[WebHID Report]', 'Report ID:', event.reportId, 'Len:', bytes.length, 'Bytes:', bytes);

        // 1. Zdekoduj tekst ASCII (zarówno cyfry, jak i litery szesnastkowe A-F)
        const rawChars = bytes.map(b => (b >= 32 && b <= 126) ? String.fromCharCode(b) : ' ').join('');
        console.log('[WebHID Decoded Text]', rawChars);

        // 1a. Ciąg szesnastkowy 10 znaków (np. 3C0015571E lub R4A0015571E)
        const hexMatch = rawChars.match(/[0-9A-Fa-f]{10}/);
        if (hexMatch) {
          const hex10 = hexMatch[0].toUpperCase();
          const card40 = BigInt('0x' + hex10).toString();
          const parsed = parseAnyCard(card40);
          setFormData(prev => ({ ...prev, transponderCode: card40 }));
          if (parsed && parsed.prefixHex) setCardPrefix(parsed.prefixHex);
          setUsbStatus(`✓ Pomyślnie wczytano kartę: ${card40} (HEX: ${hex10})`);
          setTimeout(() => setUsbStatus(null), 5000);
          setIsReadingUsb(false);
          return;
        }

        // 1b. Ciąg cyfr dziesiętnych o długości 6-14 znaków (np. 0001398558 lub 257714522910)
        const digitMatch = rawChars.match(/\d{6,14}/);
        if (digitMatch) {
          const digits = digitMatch[0];
          const parsed = parseAnyCard(digits, cardPrefix || '3c00');
          const finalCode = parsed.bit40 || digits;
          setFormData(prev => ({ ...prev, transponderCode: finalCode }));
          if (parsed && parsed.prefixHex) setCardPrefix(parsed.prefixHex);
          setUsbStatus(`✓ Pomyślnie wczytano kartę: ${finalCode}`);
          setTimeout(() => setUsbStatus(null), 5000);
          setIsReadingUsb(false);
          return;
        }

        // 1c. Format Wiegand "009,47587"
        const wiegandMatch = rawChars.match(/\d{1,3}\s*,\s*\d{1,5}/);
        if (wiegandMatch) {
          const wStr = wiegandMatch[0].replace(/\s+/g, '');
          const parsed = parseAnyCard(wStr, cardPrefix || '3c00');
          const finalCode = parsed.bit40 || wStr;
          setFormData(prev => ({ ...prev, transponderCode: finalCode }));
          if (parsed && parsed.prefixHex) setCardPrefix(parsed.prefixHex);
          setUsbStatus(`✓ Pomyślnie wczytano kartę: ${finalCode} (Wiegand: ${wStr})`);
          setTimeout(() => setUsbStatus(null), 5000);
          setIsReadingUsb(false);
          return;
        }

        // 2. Wyszukanie 5-bajtowej sygnatury binarnej transpondera EM4100
        for (let i = 0; i <= bytes.length - 5; i++) {
          if (bytes[i] !== 0) {
            let hex = '';
            for (let j = 0; j < 5; j++) {
              hex += bytes[i + j].toString(16).padStart(2, '0');
            }
            try {
              const codeBig = BigInt('0x' + hex);
              if (codeBig > 1000000n) {
                const finalCode = codeBig.toString();
                const parsed = parseAnyCard(finalCode);
                setFormData(prev => ({ ...prev, transponderCode: finalCode }));
                if (parsed && parsed.prefixHex) setCardPrefix(parsed.prefixHex);
                setUsbStatus(`✓ Pomyślnie wczytano kartę: ${finalCode} (HEX: ${hex.toUpperCase()})`);
                setTimeout(() => setUsbStatus(null), 5000);
                setIsReadingUsb(false);
                return;
              }
            } catch (e) {}
          }
        }

        // 3. Fallback diagnostyczny na żywo
        const nonZero = bytes.filter(b => b !== 0);
        if (nonZero.length > 0) {
          const hexDump = bytes.slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join(' ');
          setUsbStatus(`Odebrano bajty z czytnika: [${hexDump}]...`);
        }
      };
    } catch (err) {
      console.error('[WebHID Error]', err);
      setUsbStatus(`Błąd połączenia z czytnikiem: ${err.message}`);
      setIsReadingUsb(false);
    }
  };

  // Obliczone 3 formaty karty
  const cardFormats = parseAnyCard(formData.transponderCode, cardPrefix);

  // Konwersja wprowadzonego tekstu do kodu Roger
  const handleAutoConvertCode = () => {
    const parsed = parseAnyCard(formData.transponderCode, cardPrefix);
    if (parsed.bit40 && parsed.bit40 !== formData.transponderCode) {
      setFormData(prev => ({ ...prev, transponderCode: parsed.bit40 }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    // Blokada zapisu, jeśli karta jest już przypisana do innej osoby
    if (cardCheck && cardCheck.status === 'TAKEN') {
      setError(`Nie można zapisać: ${cardCheck.message}. Do jednej osoby może być przypisana tylko jedna karta.`);
      return;
    }

    setLoading(true);

    const parsed = parseAnyCard(formData.transponderCode, cardPrefix);
    const payload = {
      ...formData,
      transponderCode: parsed.bit40 || formData.transponderCode
    };

    const actionTitle = isEditing
      ? `Aktualizacja użytkownika #${user.id} (${formData.firstName} ${formData.lastName})`
      : `Dodawanie użytkownika ${formData.firstName} ${formData.lastName}`;

    if (window.startTransmissionConsole) {
      window.startTransmissionConsole(actionTitle, `Rozpoczęcie operacji: ${actionTitle}...`);
    }

    // Zamykamy okno edycji użytkownika, aby nie blokowało interfejsu
    onClose();

    try {
      const url = isEditing ? `/api/users/${user.id}` : '/api/users';
      const method = isEditing ? 'PUT' : 'POST';

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Wystąpił błąd podczas zapisu');
      }

      if (window.finishTransmissionConsole) {
        window.finishTransmissionConsole({
          success: true,
          hasWarnings: data.hasWarnings,
          lines: data.lines,
          log: data.log
        });
      }

      // Rozsyłamy zdarzenie do odświeżenia tabeli użytkowników i zdarzeń
      window.dispatchEvent(new CustomEvent('roger_users_updated'));
      if (onSave) onSave();
    } catch (err) {
      console.error('[UserModal save error]', err);
      if (window.finishTransmissionConsole) {
        window.finishTransmissionConsole({
          success: false,
          error: err.message
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!user || !user.id || user.id === -1) return;
    const fullName = `${formData.firstName} ${formData.lastName}`.trim() || `ID #${user.id}`;

    const confirmed = await confirm({
      title: 'Usunąć posiadacza karty?',
      message: `Czy na pewno chcesz bezpowrotnie usunąć użytkownika "${fullName}" (ID: ${user.id}) z bazy PR Master i wszystkich kontrolerów Roger?`,
      confirmText: 'Usuń osobę',
      cancelText: 'Anuluj',
      confirmType: 'danger'
    });

    if (!confirmed) return;

    setDeleting(true);
    setError(null);

    const actionTitle = `Usuwanie użytkownika #${user.id} (${fullName})`;
    if (window.startTransmissionConsole) {
      window.startTransmissionConsole(actionTitle, `Wysyłanie polecenia usunięcia użytkownika #${user.id} do centrali Roger PR Master...`);
    }

    try {
      const res = await authFetch(`/api/users/${user.id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Błąd podczas usuwania użytkownika');
      }

      if (window.finishTransmissionConsole) {
        window.finishTransmissionConsole({
          success: true,
          lines: [
            `Pomyślnie usunięto użytkownika ${fullName} (ID: ${user.id}) z bazy Roger PR Master.`,
            'Uprawnienia i karty użytkownika zostały skasowane z kontrolerów.'
          ]
        });
      }

      if (onSave) onSave();
      onClose();
    } catch (err) {
      setError(err.message);
      if (window.finishTransmissionConsole) {
        window.finishTransmissionConsole({
          success: false,
          error: err.message
        });
      }
    } finally {
      setDeleting(false);
    }
  };

  return createPortal(
    <div className="modal-overlay">
      <div
        className="modal-content"
        style={{
          maxWidth: '880px',
          width: '95vw',
          maxHeight: '92vh'
        }}
      >
        <div className="modal-header">
          <div className="modal-header-left">
            <div className="modal-header-icon">
              <UserIcon size={18} />
            </div>
            <div>
              <h3 className="modal-title">
                {isEditing ? `Edycja posiadacza karty #${user.id}` : 'Dodaj nowego posiadacza karty'}
              </h3>
              <p className="modal-subtitle">
                {isEditing
                  ? 'Zmiana danych, numeru transpondera, kodu PIN i uprawnień dostępu'
                  : 'Rejestracja nowej osoby i przypisanie karty w systemie Roger PR Master'}
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {isEditing && (
              <button
                type="button"
                className="action-panel-btn compact primary"
                onClick={() => setShowHistoryModal(true)}
                style={{
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  borderRadius: '8px',
                  background: 'rgba(56, 189, 248, 0.1)',
                  color: '#38bdf8'
                }}
                title="Zobacz pełną historię użycia karty i rejestr zdarzeń tego użytkownika"
              >
                <HistoryIcon size={14} color="#38bdf8" /> Historia zdarzeń
              </button>
            )}
            <button
              type="button"
              className="modal-close-btn"
              onClick={onClose}
              aria-label="Zamknij"
              title="Zamknij"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {error && <div className="alert-box error" style={{ margin: 0 }}>{error}</div>}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
            gap: '1.25rem',
            alignItems: 'start'
          }}>
            {/* LEWA KOLUMNA: DANE OSOBOWE I POLA ROZSZERZONE / NOTATKI */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.3rem' }}>
                Dane osobowe i notatki
              </div>

              {/* Imię i Nazwisko */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }}>Imię *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. Jan"
                    value={formData.firstName}
                    onChange={e => setFormData({ ...formData, firstName: e.target.value })}
                    required
                    style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }}>Nazwisko *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. Kowalski"
                    value={formData.lastName}
                    onChange={e => setFormData({ ...formData, lastName: e.target.value })}
                    required
                    style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                  />
                </div>
              </div>

              {/* Grupa dostępu */}
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }}>Grupa dostępu</label>
                <select
                  className="form-input"
                  value={formData.group}
                  onChange={e => setFormData({ ...formData, group: e.target.value })}
                  style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                >
                  {safeGroups.map(g => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                  {safeGroups.length === 0 && (
                    <option value="Bez grupy">Bez grupy</option>
                  )}
                </select>

                {accessMap && (() => {
                  const allowed = accessMap.byGroup?.[formData.group] || [];
                  return (
                    <div style={{ marginTop: '0.45rem', display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <ShieldIcon size={11} color="#38bdf8" /> Strefy dostępu:
                      </span>
                      {allowed.length > 0 ? allowed.map((item) => {
                        const readers = zoneReadersMap[item.zone] || [];
                        const tooltip = readers.length > 0
                          ? `Strefa ${item.zone} (${item.schedule}) — czytniki: ${readers.join(', ')}`
                          : `Strefa ${item.zone} (${item.schedule})`;
                        return (
                          <span
                            key={item.zone}
                            className="badge badge-info"
                            title={tooltip}
                            style={{ fontSize: '0.7rem', padding: '0.15rem 0.45rem' }}
                          >
                            {item.zone}
                            {item.schedule && item.schedule !== '00:00-23:59' ? ` (${item.schedule})` : ''}
                          </span>
                        );
                      }) : (
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                          Brak przypisanego dostępu do stref
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Nr ewidencyjny & Telefon */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }} title="Pole <evidence> w Roger PR Master">
                    Nr ewidencyjny / ID akt
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. PRAC/2026/01"
                    value={formData.evidence}
                    onChange={e => setFormData({ ...formData, evidence: e.target.value })}
                    style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }} title="Pole <custom3> w Roger PR Master">
                    Telefon / Kontakt
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. +48 600..."
                    value={formData.custom3}
                    onChange={e => setFormData({ ...formData, custom3: e.target.value })}
                    style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                  />
                </div>
              </div>

              {/* Stanowisko / Dział & Pole dodatkowe */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }} title="Pole <custom2> w Roger PR Master">
                    Stanowisko / Dział
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. Dział IT / Pok. 12"
                    value={formData.custom2}
                    onChange={e => setFormData({ ...formData, custom2: e.target.value })}
                    style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }} title="Pole <custom4> w Roger PR Master">
                    Pole dodatkowe / Inne
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. Szafka 45 / Auto"
                    value={formData.custom4}
                    onChange={e => setFormData({ ...formData, custom4: e.target.value })}
                    style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem' }}
                  />
                </div>
              </div>

              {/* Notatka / Uwagi */}
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }} title="Pole <custom1> w Roger PR Master i bazie SQLite">
                  <NoteIcon size={13} color="#f59e0b" />
                  Notatka / Uwagi do posiadacza karty
                </label>
                <textarea
                  className="form-input"
                  rows={2}
                  placeholder="Wpisz uwagi o wydaniu karty, kaucji, upoważnieniach do stref, dacie zdania..."
                  value={formData.custom1}
                  onChange={e => setFormData({ ...formData, custom1: e.target.value })}
                  style={{ fontSize: '0.85rem', padding: '0.45rem 0.65rem', resize: 'vertical', minHeight: '52px', fontFamily: 'inherit' }}
                />
              </div>
            </div>

            {/* PRAWA KOLUMNA: KARTA ZBLIŻENIOWA, CZYTNIK USB, PIN, STATUS */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.3rem' }}>
                Karta zbliżeniowa i uprawnienia
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <label className="form-label" style={{ margin: 0, fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <CardIcon size={14} color="#38bdf8" />
                    Numer karty transpondera
                  </label>
                  {canUseReader && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={startCardScan}
                      style={{
                        fontSize: '0.74rem',
                        padding: '0.2rem 0.55rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        borderColor: isReadingUsb ? '#eab308' : '#10b981',
                        color: isReadingUsb ? '#facc15' : '#34d399',
                        background: isReadingUsb ? 'rgba(234, 179, 8, 0.15)' : 'rgba(16, 185, 129, 0.1)'
                      }}
                      title="Aktywuj czytnik USB Roger RUD-2 i wczytaj kartę"
                    >
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: isReadingUsb ? '#eab308' : '#10b981', display: 'inline-block' }} />
                      {isReadingUsb ? 'Czekam na kartę...' : 'Wczytaj z czytnika USB'}
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="np. 257714522910 lub 009,47587"
                    value={formData.transponderCode}
                    onChange={e => setFormData({ ...formData, transponderCode: e.target.value })}
                    onBlur={handleAutoConvertCode}
                    style={{
                      flex: 1,
                      fontFamily: 'monospace',
                      fontSize: '0.85rem',
                      padding: '0.45rem 0.65rem',
                      borderColor: cardCheck.status === 'TAKEN'
                        ? '#ef4444'
                        : cardCheck.status === 'AVAILABLE'
                          ? '#10b981'
                          : cardCheck.status === 'CURRENT_USER'
                            ? '#0284c7'
                            : undefined,
                      boxShadow: cardCheck.status === 'TAKEN' ? '0 0 0 1px rgba(239,68,68,0.3)' : undefined
                    }}
                  />
                  {formData.transponderCode && (formData.transponderCode.includes(',') || /^\d{1,8}$/.test(formData.transponderCode)) && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleAutoConvertCode}
                      title="Konwertuj format Wiegand/Facility na kod PR Master"
                      style={{ padding: '0 0.55rem', fontSize: '0.78rem' }}
                    >
                      Przelicz
                    </button>
                  )}
                </div>

                {/* Status weryfikacji karty (Wolna / Zajęta / Własna) */}
                {formData.transponderCode && (
                  <div style={{
                    marginTop: '0.4rem',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '6px',
                    fontSize: '0.78rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    transition: 'all 0.2s ease',
                    ...(cardCheck.checking ? {
                      background: 'rgba(59, 130, 246, 0.08)',
                      border: '1px solid rgba(59, 130, 246, 0.25)',
                      color: '#93c5fd'
                    } : cardCheck.status === 'AVAILABLE' ? {
                      background: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(16, 185, 129, 0.4)',
                      color: '#34d399'
                    } : cardCheck.status === 'CURRENT_USER' ? {
                      background: 'rgba(56, 189, 248, 0.12)',
                      border: '1px solid rgba(56, 189, 248, 0.35)',
                      color: '#38bdf8'
                    } : cardCheck.status === 'TAKEN' ? {
                      background: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid #ef4444',
                      color: '#f87171'
                    } : cardCheck.status === 'INVALID' ? {
                      background: 'rgba(234, 179, 8, 0.12)',
                      border: '1px solid #eab308',
                      color: '#facc15'
                    } : {
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      color: 'var(--text-muted)'
                    })
                  }}>
                    {cardCheck.checking ? (
                      <>
                        <span style={{
                          display: 'inline-block',
                          width: 14,
                          height: 14,
                          border: '2px solid rgba(147, 197, 253, 0.3)',
                          borderTopColor: '#93c5fd',
                          borderRadius: '50%',
                          animation: 'spin 0.8s linear infinite'
                        }} />
                        <span>Weryfikacja dostępności karty w systemie...</span>
                      </>
                    ) : cardCheck.status === 'AVAILABLE' ? (
                      <>
                        <CheckIcon size={16} color="#10b981" />
                        <div>
                          <strong style={{ color: '#34d399' }}>Karta wolna</strong>
                          <span style={{ marginLeft: '0.35rem', opacity: 0.9 }}>— brak przypisania w systemie. Możesz ją nadać.</span>
                        </div>
                      </>
                    ) : cardCheck.status === 'CURRENT_USER' ? (
                      <>
                        <InfoIcon size={16} color="#38bdf8" />
                        <div>
                          <strong style={{ color: '#38bdf8' }}>Aktualna karta użytkownika</strong>
                          <span style={{ marginLeft: '0.35rem', opacity: 0.9 }}>— przypisana do tego profilu.</span>
                        </div>
                      </>
                    ) : cardCheck.status === 'TAKEN' ? (
                      <>
                        <WarningIcon size={18} color="#ef4444" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, color: '#f87171' }}>KARTA JEST JUŻ ZAJĘTA!</div>
                          <div style={{ fontSize: '0.74rem', marginTop: '0.12rem', color: '#fca5a5' }}>
                            {cardCheck.message}
                          </div>
                          <div style={{
                            fontSize: '0.73rem',
                            marginTop: '0.25rem',
                            color: '#fecaca',
                            fontWeight: 500,
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '0.35rem',
                            lineHeight: '1.3'
                          }}>
                            <WarningIcon size={13} color="#f87171" style={{ flexShrink: 0, marginTop: '2px' }} />
                            <span>Tylko jedna karta może być przypisana do osoby. Zapis został zablokowany, aby zapobiec konfliktom.</span>
                          </div>
                          {cardCheck.owner && canEditUsers && (
                            <div style={{ marginTop: '0.45rem' }}>
                              <button
                                type="button"
                                onClick={() => handleSwitchToOwner(cardCheck.owner)}
                                style={{
                                  background: 'rgba(239, 68, 68, 0.28)',
                                  border: '1px solid #ef4444',
                                  color: '#ffffff',
                                  cursor: 'pointer',
                                  padding: '0.25rem 0.65rem',
                                  borderRadius: '4px',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  whiteSpace: 'nowrap',
                                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.2)',
                                  transition: 'all 0.15s ease'
                                }}
                                onMouseEnter={e => {
                                  e.currentTarget.style.background = '#ef4444';
                                }}
                                onMouseLeave={e => {
                                  e.currentTarget.style.background = 'rgba(239, 68, 68, 0.28)';
                                }}
                                title={`Przełącz formularz na edycję użytkownika ${cardCheck.owner.name} (#${cardCheck.owner.id})`}
                              >
                                <EditIcon size={12} color="#ffffff" />
                                <span>Edytuj profil: {cardCheck.owner.name}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    ) : cardCheck.status === 'INVALID' ? (
                      <>
                        <WarningIcon size={16} color="#eab308" />
                        <div>
                          <strong style={{ color: '#facc15' }}>Nieprawidłowy format</strong>
                          <span style={{ marginLeft: '0.35rem', opacity: 0.9 }}>— dopuszczalne są tylko cyfry, format Wiegand lub HEX.</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                )}

                {/* Podgląd formatów karty */}
                {formData.transponderCode && cardFormats.bit40 && (
                  <div style={{
                    marginTop: '0.4rem',
                    padding: '0.4rem 0.6rem',
                    borderRadius: '6px',
                    background: 'rgba(30, 41, 59, 0.7)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.25rem',
                    fontSize: '0.75rem'
                  }}>
                    <div style={{ color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.7rem' }}>Formaty karty transpondera:</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.35rem', fontFamily: 'monospace' }}>
                      <div style={{ background: 'rgba(56, 189, 248, 0.1)', padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid rgba(56, 189, 248, 0.2)' }}>
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.65rem' }}>40-bit (Roger)</div>
                        <strong style={{ color: '#38bdf8', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{cardFormats.bit40}</strong>
                      </div>
                      <div style={{ background: 'rgba(52, 211, 153, 0.1)', padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid rgba(52, 211, 153, 0.2)' }}>
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.65rem' }}>24-bit (nadruk)</div>
                        <strong style={{ color: '#34d399', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{cardFormats.bit24}</strong>
                      </div>
                      <div style={{ background: 'rgba(251, 191, 36, 0.1)', padding: '0.25rem 0.4rem', borderRadius: '4px', border: '1px solid rgba(251, 191, 36, 0.2)' }}>
                        <div style={{ color: 'var(--text-dim)', fontSize: '0.65rem' }}>8,16 (Wiegand)</div>
                        <strong style={{ color: '#fbbf24', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>{cardFormats.bit8_16}</strong>
                      </div>
                    </div>
                    {isEditing && canViewHistory && (
                      <div style={{ marginTop: '0.35rem', display: 'flex', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: '#38bdf8',
                            cursor: 'pointer',
                            fontSize: '0.75rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            textDecoration: 'underline',
                            textUnderlineOffset: '3px'
                          }}
                          onClick={() => setShowHistoryModal(true)}
                          title="Historia zdarzeń dla tej karty i użytkownika"
                        >
                          <HistoryIcon size={12} color="#38bdf8" /> Zobacz historię zdarzeń i wejść tej osoby
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {usbStatus && (
                  <div style={{
                    marginTop: '0.35rem',
                    padding: '0.35rem 0.65rem',
                    borderRadius: '6px',
                    fontSize: '0.75rem',
                    background: 'rgba(16, 185, 129, 0.15)',
                    border: '1px solid #10b981',
                    color: '#34d399'
                  }}>
                    {usbStatus}
                  </div>
                )}

                {serverReaderConnected && !usbStatus && (
                  <div style={{
                    marginTop: '0.35rem',
                    padding: '0.3rem 0.55rem',
                    borderRadius: '6px',
                    fontSize: '0.72rem',
                    background: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    color: '#34d399',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
                    <span>Czytnik USB RUD-2 podłączony i aktywny</span>
                  </div>
                )}
              </div>

              {/* Kod PIN (domyślnie zasłonięty kropkami z przyciskiem odsłonięcia SVG) */}
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '0.82rem', marginBottom: '0.25rem' }}>Kod PIN (Klawiatura)</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    type={showPin ? 'text' : 'password'}
                    className="form-input"
                    placeholder="np. 123456"
                    value={formData.keyboardCode}
                    onChange={e => setFormData({ ...formData, keyboardCode: e.target.value })}
                    style={{
                      width: '100%',
                      fontSize: '0.85rem',
                      padding: '0.45rem 2.4rem 0.45rem 0.65rem',
                      letterSpacing: !showPin && formData.keyboardCode ? '0.15em' : 'normal',
                      fontFamily: !showPin && formData.keyboardCode ? 'caption, monospace' : 'monospace'
                    }}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin(prev => !prev)}
                    title={showPin ? 'Zasłoń kod PIN' : 'Odsłoń kod PIN'}
                    style={{
                      position: 'absolute',
                      right: '0.4rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '0.25rem',
                      color: showPin ? '#38bdf8' : 'var(--text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '4px',
                      transition: 'color 0.15s ease'
                    }}
                    tabIndex={-1}
                  >
                    {showPin ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                  </button>
                </div>
                <small style={{ color: 'var(--text-dim)', fontSize: '0.72rem', display: 'block', marginTop: '0.2rem' }}>
                  Opcjonalny kod PIN dla czytników z klawiaturą (domyślnie zamaskowany).
                </small>
              </div>

              {/* Status aktywny */}
              <div className="form-group" style={{
                margin: 0,
                marginTop: '0.2rem',
                padding: '0.55rem 0.75rem',
                borderRadius: '6px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem'
              }}>
                <input
                  type="checkbox"
                  id="userActive"
                  checked={formData.active}
                  onChange={e => setFormData({ ...formData, active: e.target.checked })}
                  style={{ width: '16px', height: '16px', accentColor: '#3b82f6', cursor: 'pointer' }}
                />
                <label htmlFor="userActive" style={{ cursor: 'pointer', fontSize: '0.84rem', margin: 0, userSelect: 'none' }}>
                  <strong>Karta i uprawnienia aktywne</strong>
                  <div style={{ color: 'var(--text-dim)', fontSize: '0.72rem' }}>
                    Odznacz, aby tymczasowo zablokować dostęp bez usuwania karty.
                  </div>
                </label>
              </div>
            </div>
          </div>
          </div>

          {/* STOPKA MODALU */}
          <div className="modal-footer">
            <div>
              {isEditing && canDelete && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={handleDeleteUser}
                  disabled={loading || deleting}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', padding: '7px 14px' }}
                >
                  <TrashIcon size={14} />
                  {deleting ? 'Usuwanie...' : 'Usuń osobę'}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={loading || deleting} style={{ fontSize: '0.84rem', padding: '7px 16px' }}>
                Anuluj
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={loading || deleting || cardCheck.status === 'TAKEN' || cardCheck.checking}
                title={cardCheck.status === 'TAKEN' ? 'Karta jest już przypisana do innej osoby' : ''}
                style={{
                  fontSize: '0.84rem',
                  padding: '7px 18px',
                  ...(cardCheck.status === 'TAKEN' ? { opacity: 0.5, cursor: 'not-allowed', filter: 'grayscale(0.6)' } : {})
                }}
              >
                {loading ? 'Zapisywanie...' : (isEditing ? 'Zapisz zmiany' : 'Dodaj posiadacza karty')}
              </button>
            </div>
          </div>
        </form>
      </div>

      {showHistoryModal && canViewHistory && (
        <UserHistoryModal
          user={{
            id: user?.id,
            name: `${formData.firstName} ${formData.lastName}`.trim() || user?.name || `Użytkownik #${user?.id}`,
            card40: cardFormats.bit40 || formData.transponderCode,
            card24: cardFormats.bit24,
            card8_16: cardFormats.bit8_16,
            group: formData.group
          }}
          cardCode={cardFormats.bit40 || formData.transponderCode}
          canExport={canExportHistory}
          onClose={() => setShowHistoryModal(false)}
        />
      )}
    </div>,
    document.body
  );
}
