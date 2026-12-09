// Decode one photo at a time into a bounded bitmap, before creating any base64.
const photoUpload = (() => {
  const tooLarge = () => new Error('Фото слишком большое. Сними один лист ближе или выбери меньшее разрешение камеры.');
  const unsupported = () => new Error('Не удалось открыть фото. Выбери изображение JPEG или PNG.');

  async function dimensions(file) {
    if (!file?.size || file.size > 40 * 1024 * 1024) throw tooLarge();
    const bytes = new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer());
    const view = new DataView(bytes.buffer);
    let width, height, orientation = 1;
    if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
      width = view.getUint32(16); height = view.getUint32(20);
    } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2;
      while (offset + 4 <= bytes.length) {
        if (bytes[offset++] !== 0xff) break;
        while (bytes[offset] === 0xff) offset++;
        const marker = bytes[offset++];
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        const length = view.getUint16(offset), end = offset + length;
        if (length < 2 || end > bytes.length) break;
        if (marker === 0xe1 && length >= 16 && view.getUint32(offset + 2) === 0x45786966 && view.getUint16(offset + 6) === 0) {
          const tiff = offset + 8, little = view.getUint16(tiff) === 0x4949;
          if (view.getUint16(tiff, little) === 0x4949 || view.getUint16(tiff) === 0x4d4d) {
            const directory = tiff + view.getUint32(tiff + 4, little);
            if (directory >= tiff && directory + 2 <= end) {
              const count = view.getUint16(directory, little);
              for (let n = 0, pos = directory + 2; n < count && pos + 12 <= end; n++, pos += 12) {
                if (view.getUint16(pos, little) === 0x112 && view.getUint16(pos + 2, little) === 3 && view.getUint32(pos + 4, little) === 1) {
                  orientation = view.getUint16(pos + 8, little); break;
                }
              }
            }
          }
        }
        if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && length >= 7) {
          height = view.getUint16(offset + 3); width = view.getUint16(offset + 5);
        }
        offset = end;
      }
    } else throw unsupported();
    if (!width || !height) throw unsupported();
    if (width * height > 100_000_000) throw tooLarge();
    return orientation >= 5 && orientation <= 8 ? {width:height,height:width} : {width,height};
  }

  async function resize(file, {edge = 2400, pixels = 4_000_000, bytes = 1536 * 1024} = {}) {
    const size = await dimensions(file);
    const scale = Math.min(1, edge / size.width, edge / size.height, Math.sqrt(pixels / (size.width * size.height)));
    const width = Math.max(1, Math.floor(size.width * scale)), height = Math.max(1, Math.floor(size.height * scale));
    let source, canvas;
    try {
      if (typeof createImageBitmap === 'function') {
        source = await createImageBitmap(file, {resizeWidth:width,resizeHeight:height,resizeQuality:'high',imageOrientation:'from-image'});
      } else {
        if (size.width * size.height > 16_000_000) throw tooLarge();
        source = new Image();
        const url = URL.createObjectURL(file);
        try { await new Promise((resolve,reject) => {source.onload=resolve;source.onerror=()=>reject(unsupported());source.src=url;}); }
        finally { URL.revokeObjectURL(url); }
      }
      canvas = document.createElement('canvas'); canvas.width=width; canvas.height=height;
      const context=canvas.getContext('2d');
      if (!context) throw tooLarge();
      context.fillStyle='#fff'; context.fillRect(0,0,width,height);
      context.drawImage(source,0,0,width,height);
      source.close?.(); if (source instanceof HTMLImageElement) source.src=''; source=null;
      for (const quality of [0.9,0.78,0.65,0.55]) {
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if (!blob) throw tooLarge();
        if (blob.size <= bytes) return blob;
      }
      throw tooLarge();
    } catch (error) {
      if (error?.name === 'InvalidStateError' || error?.name === 'EncodingError') throw unsupported();
      throw error;
    } finally {
      source?.close?.();
      if (source instanceof HTMLImageElement) source.src='';
      if (canvas) {canvas.width=1;canvas.height=1;}
    }
  }

  async function prepare(file) {
    const blob = await resize(file);
    const data = await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>{const value=reader.result;resolve(value.slice(value.indexOf(',')+1));};
      reader.onerror=()=>reject(new Error('Не удалось прочитать фото. Выбери его ещё раз.'));
      reader.readAsDataURL(blob);
    });
    return {data,mimeType:blob.type};
  }
  return {prepare,thumbnail:file=>resize(file,{edge:240,pixels:57_600,bytes:128*1024})};
})();
