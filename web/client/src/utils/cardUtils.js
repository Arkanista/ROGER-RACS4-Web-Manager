/**
 * Konwersja formatów kart zbliżeniowych (40-bit Roger, 24-bit dziesiętny, 8,16 Wiegand)
 */
export function convertCardFormats(code40Str, defaultPrefix = '3c00') {
  if (!code40Str) return { card40: '', card24: '', card8_16: '' };
  const cleaned = String(code40Str).trim();
  if (!cleaned) return { card40: '', card24: '', card8_16: '' };

  try {
    let lower24 = 0;
    let card40 = cleaned;

    // 1. Format Wiegand: np. "031,20263" lub "146,16517"
    if (cleaned.includes(',')) {
      const parts = cleaned.split(',');
      const fac = parseInt(parts[0].trim(), 10);
      const card = parseInt(parts[1].trim(), 10);
      if (!isNaN(fac) && !isNaN(card)) {
        lower24 = ((fac & 0xFF) << 16) | (card & 0xFFFF);
        const cleanPref = defaultPrefix.toLowerCase().replace('0x', '').padStart(4, '0');
        card40 = BigInt('0x' + cleanPref + lower24.toString(16).padStart(6, '0')).toString();
      }
    } 
    // 2. Format HEX: np. "49001F4F27" lub "0x49001F4F27"
    else if (/^(0x)?[0-9a-fA-F]{8,14}$/i.test(cleaned) && (/[a-fA-F]/i.test(cleaned) || cleaned.startsWith('0x'))) {
      const hexClean = cleaned.toLowerCase().replace(/^0x/, '');
      const hexBig = BigInt('0x' + hexClean);
      card40 = hexBig.toString();
      lower24 = Number(hexBig & 0xFFFFFFn);
    }
    // 3. Format Dziesiętny:
    else if (/^\d+$/.test(cleaned)) {
      const dec = BigInt(cleaned);
      if (dec < 16777216n) {
        // Liczba w zakresie 24-bit (0..16777215)
        lower24 = Number(dec);
        const cleanPref = defaultPrefix.toLowerCase().replace('0x', '').padStart(4, '0');
        card40 = BigInt('0x' + cleanPref + lower24.toString(16).padStart(6, '0')).toString();
      } else {
        // Liczba 40-bit dziesiętna (Roger)
        lower24 = Number(dec & 0xFFFFFFn);
        card40 = cleaned;
      }
    } else {
      return { card40: cleaned, card24: '', card8_16: '' };
    }

    const card24 = String(lower24).padStart(10, '0');
    const facility8 = (lower24 >> 16) & 0xFF;
    const card16 = lower24 & 0xFFFF;
    const card8_16 = `${String(facility8).padStart(3, '0')},${String(card16).padStart(5, '0')}`;
    return {
      card40,
      card24,
      card8_16
    };
  } catch (e) {
    return { card40: cleaned, card24: '', card8_16: '' };
  }
}
