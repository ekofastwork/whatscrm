document.addEventListener('DOMContentLoaded', async () => {
  const importButton = document.getElementById('importContacts');
  const contactFile = document.getElementById('contactFile');
  const contactData = document.getElementById('contactData');
  const messageInput = document.getElementById('message');
  const intervalMode = document.getElementById('intervalMode');
  const fixedIntervalInput = document.getElementById('fixedInterval');
  const minIntervalInput = document.getElementById('minInterval');
  const maxIntervalInput = document.getElementById('maxInterval');
  const errorActionInput = document.getElementById('errorAction');
  const imageInput = document.getElementById('imageAttachment');
  const imageFileName = document.getElementById('imageFileName');
  const scheduleInput = document.getElementById('scheduleAt');
  const templateNameInput = document.getElementById('templateName');
  const savedTemplatesSelect = document.getElementById('savedTemplates');
  const fixedIntervalGroup = document.getElementById('fixedIntervalGroup');
  const randomIntervalGroup = document.getElementById('randomIntervalGroup');

  function getIntervalSettings() {
    const mode = intervalMode.value;
    if (mode === 'fixed') {
      const seconds = Math.max(1, Number(fixedIntervalInput.value) || 30);
      return { intervalMode: 'fixed', interval: seconds, minInterval: seconds, maxInterval: seconds };
    }
    const min = Math.max(1, Number(minIntervalInput.value) || 5);
    const max = Math.max(1, Number(maxIntervalInput.value) || 30);
    if (max < min) throw new Error('Batas maksimum interval harus sama atau lebih besar dari batas minimum.');
    return { intervalMode: 'random', interval: max, minInterval: min, maxInterval: max };
  }

  intervalMode?.addEventListener('change', () => {
    const isFixed = intervalMode.value === 'fixed';
    fixedIntervalGroup.style.display = isFixed ? 'block' : 'none';
    randomIntervalGroup.style.display = isFixed ? 'none' : 'block';
  });
  const startButton = document.getElementById('startButton');
  const statusDiv = document.getElementById('status');
  const logList = document.getElementById('logList');
  const clearLogsButton = document.getElementById('clearLogs');

  async function loadTemplates() {
    const data = await chrome.storage.local.get('whatscrmTemplates');
    const templates = Array.isArray(data.whatscrmTemplates) ? data.whatscrmTemplates : [];
    savedTemplatesSelect.replaceChildren(new Option('Pilih template tersimpan', ''));
    templates.forEach((item, index) => savedTemplatesSelect.add(new Option(item.name, String(index))));
  }

  document.getElementById('saveTemplate')?.addEventListener('click', async () => {
    const name = templateNameInput.value.trim(), text = messageInput.value.trim();
    if (!name || !text) { showStatus('Isi nama dan isi template terlebih dahulu.', 'error'); return; }
    const data = await chrome.storage.local.get('whatscrmTemplates');
    const templates = Array.isArray(data.whatscrmTemplates) ? data.whatscrmTemplates : [];
    const index = templates.findIndex(item => item.name.toLowerCase() === name.toLowerCase());
    const item = { name, text, updatedAt: new Date().toISOString() };
    if (index >= 0) templates[index] = item; else templates.push(item);
    await chrome.storage.local.set({ whatscrmTemplates: templates });
    await loadTemplates(); showStatus('Template "' + name + '" berhasil disimpan.', 'success');
  });
  savedTemplatesSelect?.addEventListener('change', async () => {
    if (savedTemplatesSelect.value === '') return;
    const data = await chrome.storage.local.get('whatscrmTemplates');
    const item = (data.whatscrmTemplates || [])[Number(savedTemplatesSelect.value)];
    if (item) { messageInput.value = item.text; templateNameInput.value = item.name; showStatus('Template dimuat: ' + item.name, 'success'); }
  });
  document.getElementById('deleteTemplate')?.addEventListener('click', async () => {
    if (savedTemplatesSelect.value === '') { showStatus('Pilih template yang ingin dihapus.', 'error'); return; }
    const data = await chrome.storage.local.get('whatscrmTemplates');
    const templates = Array.isArray(data.whatscrmTemplates) ? data.whatscrmTemplates : [];
    const removed = templates.splice(Number(savedTemplatesSelect.value), 1)[0];
    await chrome.storage.local.set({ whatscrmTemplates: templates }); await loadTemplates();
    showStatus('Template "' + (removed?.name || '') + '" dihapus.', 'success');
  });
  imageInput?.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageFileName.textContent = file ? file.name + ' (' + Math.round(file.size / 1024) + ' KB)' : 'Belum ada gambar dipilih.';
  });
  document.getElementById('clearSchedule')?.addEventListener('click', () => { scheduleInput.value = ''; });

  function renderLogs(logs = []) {
    if (!logList) return;
    logList.replaceChildren();
    if (!logs.length) {
      const empty = document.createElement('div');
      empty.textContent = 'Belum ada aktivitas.';
      logList.appendChild(empty);
      return;
    }
    logs.slice(0, 100).forEach(log => {
      const item = document.createElement('div');
      item.className = 'log-item ' + String(log.type || '').toLowerCase();
      const time = document.createElement('small');
      time.textContent = log.time ? new Date(log.time).toLocaleString() : '';
      const message = document.createElement('div');
      message.textContent = '[' + (log.type || 'INFO') + '] ' + (log.message || '');
      item.append(time, message);
      logList.appendChild(item);
    });
  }

  async function loadLogs() {
    const data = await chrome.storage.local.get('whatscrmLogs');
    renderLogs(data.whatscrmLogs || []);
  }

  clearLogsButton?.addEventListener('click', async () => {
    await chrome.storage.local.set({ whatscrmLogs: [] });
    await loadLogs();
  });

  const exportLogsButton = document.getElementById('exportLogs');
  exportLogsButton?.addEventListener('click', async () => {
    const data = await chrome.storage.local.get('whatscrmLogs');
    const logs = Array.isArray(data.whatscrmLogs) ? data.whatscrmLogs : [];
    if (!logs.length) {
      showStatus('Belum ada log untuk diekspor.', 'error');
      return;
    }

    const csvCell = value => {
      let text = String(value ?? '');
      if (/^[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const rows = [
      ['Waktu', 'Tipe', 'Pesan'],
      ...logs.slice().reverse().map(log => [
        log.time ? new Date(log.time).toLocaleString() : '',
        log.type || 'INFO',
        log.message || ''
      ])
    ];
    const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'whatscrm-log-' + new Date().toISOString().replace(/[:.]/g, '-') + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showStatus(logs.length + ' log berhasil diekspor ke CSV.', 'success');
  });

  function showStatus(message, type = '') {
    statusDiv.textContent = message;
    statusDiv.className = type;
  }

  function renderStatus(status) {
    showStatus(status || 'Ready');
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, response => {
      if (chrome.runtime.lastError || !response?.ok) return;
      const queue = response.queue;
      startButton.textContent = queue?.running
        ? 'Jeda Antrean'
        : queue?.scheduled
          ? 'Batalkan Jadwal'
          : queue && queue.index < queue.contacts.length
            ? 'Lanjutkan Antrean'
            : 'Mulai Pengiriman';
    });
  }

  function parseCsvLine(line) {
    const values = [];
    let value = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && line[i + 1] === '"' && quoted) {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = !quoted;
      } else if (char === ',' && !quoted) {
        values.push(value.trim());
        value = '';
      } else {
        value += char;
      }
    }
    values.push(value.trim());
    return values;
  }

  function parseContacts(text) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
    if (!lines.length) throw new Error('File CSV kosong.');
    const first = parseCsvLine(lines[0]).map(v => v.toLowerCase());
    const hasHeader = first.some(v => ['sapaan','nama','wa'].includes(v));
    const rows = hasHeader ? lines.slice(1) : lines;
    const contacts = [];
    const invalid = [];
    rows.forEach((line, index) => {
      const c = parseCsvLine(line);
      if (c.length < 3 || !String(c[2] || '').trim()) {
        invalid.push(index + (hasHeader ? 2 : 1));
        return;
      }
      contacts.push({
        salutation: c[0] || '',
        name: c[1] || '',
        phone: String(c[2] || '').replace(/[\s()-]/g, ''),
      });
    });
    if (invalid.length) throw new Error('Kolom WA kosong pada baris: ' + invalid.join(', '));
    if (!contacts.length) throw new Error('Tidak ada kontak valid. Urutan: Sapaan,Nama,WA.');
    return contacts;
  }

  function readManualContacts() {
    return parseContacts(contactData.value);
  }

  async function readZipEntry(bytes, entry) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const offset = entry.localOffset;
    if (view.getUint32(offset, true) !== 0x04034b50) throw new Error('Struktur file Excel tidak valid.');
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const start = offset + 30 + nameLength + extraLength;
    const compressed = bytes.slice(start, start + entry.compressedSize);
    if (entry.method === 0) return compressed;
    if (entry.method !== 8) throw new Error('Metode kompresi Excel tidak didukung.');
    if (typeof DecompressionStream === 'undefined') throw new Error('Browser Chrome belum mendukung pembacaan Excel ini. Perbarui Chrome.');
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readXlsxContacts(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('File Excel tidak valid atau bukan format .xlsx.');
    const entryCount = view.getUint16(eocd + 10, true);
    let cursor = view.getUint32(eocd + 16, true);
    const entries = {};
    const decoder = new TextDecoder();
    for (let i = 0; i < entryCount; i++) {
      if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Daftar isi file Excel rusak.');
      const method = view.getUint16(cursor + 10, true);
      const compressedSize = view.getUint32(cursor + 20, true);
      const nameLength = view.getUint16(cursor + 28, true);
      const extraLength = view.getUint16(cursor + 30, true);
      const commentLength = view.getUint16(cursor + 32, true);
      const localOffset = view.getUint32(cursor + 42, true);
      const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
      entries[name] = { method, compressedSize, localOffset };
      cursor += 46 + nameLength + extraLength + commentLength;
    }

    async function xmlEntry(path) {
      const entry = entries[path];
      if (!entry) return null;
      const data = await readZipEntry(bytes, entry);
      return new DOMParser().parseFromString(decoder.decode(data), 'application/xml');
    }

    const workbook = await xmlEntry('xl/workbook.xml');
    const rels = await xmlEntry('xl/_rels/workbook.xml.rels');
    if (!workbook || !rels) throw new Error('Workbook Excel tidak dapat dibaca.');
    const sheet = workbook.getElementsByTagName('sheet')[0];
    if (!sheet) throw new Error('Tidak ditemukan sheet pada file Excel.');
    const relationId = sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const relationships = Array.from(rels.getElementsByTagName('Relationship'));
    const relation = relationships.find(item => item.getAttribute('Id') === relationId);
    if (!relation) throw new Error('Sheet pertama pada Excel tidak ditemukan.');
    let sheetPath = relation.getAttribute('Target').replace(/^\//, '');
    if (!sheetPath.startsWith('xl/')) sheetPath = 'xl/' + sheetPath.replace(/^\.\//, '');
    const sheetXml = await xmlEntry(sheetPath);
    if (!sheetXml) throw new Error('Isi sheet Excel tidak dapat dibaca.');

    const sharedXml = await xmlEntry('xl/sharedStrings.xml');
    const sharedStrings = sharedXml
      ? Array.from(sharedXml.getElementsByTagName('si')).map(si =>
          Array.from(si.getElementsByTagName('t')).map(t => t.textContent || '').join('')
        )
      : [];
    const rows = Array.from(sheetXml.getElementsByTagName('row')).map(row => {
      const values = [];
      Array.from(row.children).filter(cell => cell.tagName === 'c').forEach(cell => {
        const ref = cell.getAttribute('r') || '';
        const letters = (ref.match(/^[A-Z]+/i) || ['A'])[0].toUpperCase();
        let column = 0;
        for (const char of letters) column = column * 26 + char.charCodeAt(0) - 64;
        column -= 1;
        const type = cell.getAttribute('t');
        let value = '';
        if (type === 'inlineStr') {
          value = Array.from(cell.getElementsByTagName('t')).map(t => t.textContent || '').join('');
        } else {
          const v = cell.getElementsByTagName('v')[0];
          value = v ? v.textContent || '' : '';
          if (type === 's' && value !== '') value = sharedStrings[Number(value)] ?? '';
        }
        values[column] = value;
      });
      return values.map(value => value ?? '');
    }).filter(row => row.some(value => String(value).trim() !== ''));
    if (!rows.length) throw new Error('Sheet Excel kosong.');
    return parseContacts(rows.map(row => row.map(escapeCsv).join(',')).join('\\n'));
  }

  function escapeCsv(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  importButton?.addEventListener('click', () => contactFile?.click());
  contactFile?.addEventListener('change', async () => {
    const file = contactFile.files?.[0];
    if (!file) return;
    try {
      const fileName = file.name.toLowerCase();
      let contacts;
      if (fileName.endsWith('.csv')) {
        contacts = parseContacts(await file.text());
      } else if (fileName.endsWith('.xlsx')) {
        contacts = await readXlsxContacts(file);
      } else {
        throw new Error('Pilih file CSV atau Excel .xlsx.');
      }
      contactData.value = contacts.map(c => [c.salutation,c.name,c.phone].map(escapeCsv).join(',')).join('\n');
      showStatus(contacts.length + ' kontak berhasil diimpor.', 'success');
    } catch (error) {
      showStatus('Import gagal: ' + error.message, 'error');
    } finally {
      contactFile.value = '';
    }
  });

  async function readImageAttachment() {
    const file = imageInput?.files?.[0];
    if (!file) return null;
    if (!file.type.startsWith('image/')) throw new Error('Lampiran harus berupa gambar.');
    if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 5 MB.');
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Gagal membaca gambar.')); reader.readAsDataURL(file);
    });
    return { name: file.name, type: file.type, dataUrl };
  }

  startButton.addEventListener('click', async () => {
    const current = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (current?.queue?.running) {
      await chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
      renderStatus('Antrean dijeda. Klik Lanjutkan Antrean untuk meneruskan.');
      return;
    }
    if (current?.queue?.scheduled) {
      await chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
      renderStatus('Jadwal pengiriman dibatalkan.');
      return;
    }

    const hasPausedQueue = current?.queue && current.queue.index < current.queue.contacts.length;
    if (hasPausedQueue) {
      startButton.disabled = true;
      let intervalSettings;
      try { intervalSettings = getIntervalSettings(); } catch (error) { showStatus(error.message, 'error'); return; }
      chrome.runtime.sendMessage({ type: 'RESUME_QUEUE', ...intervalSettings, errorAction: errorActionInput.value }, response => {
        startButton.disabled = false;
        if (chrome.runtime.lastError || !response?.ok) {
          showStatus(response?.error || chrome.runtime.lastError?.message || 'Tidak bisa melanjutkan antrean.', 'error');
          return;
        }
        renderStatus(intervalSettings.intervalMode === 'fixed' ? 'Melanjutkan antrean. Interval tetap setiap ' + intervalSettings.interval + ' detik.' : 'Melanjutkan antrean. Interval acak ' + intervalSettings.minInterval + '–' + intervalSettings.maxInterval + ' detik.');
      });
      return;
    }

    let contacts;
    try {
      contacts = readManualContacts();
    } catch (error) {
      showStatus(error.message, 'error');
      return;
    }
    if (!messageInput.value.trim()) {
      showStatus('Enter a message template first.', 'error');
      return;
    }

    let intervalSettings;
    try { intervalSettings = getIntervalSettings(); } catch (error) { showStatus(error.message, 'error'); return; }

    let image, scheduledAt;
    try {
      image = await readImageAttachment();
      scheduledAt = scheduleInput.value ? new Date(scheduleInput.value).getTime() : null;
      if (scheduledAt && (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now())) throw new Error('Jadwal harus berada di waktu mendatang.');
    } catch (error) { showStatus(error.message, 'error'); return; }

    startButton.disabled = true;
    chrome.runtime.sendMessage({
      type: 'START_QUEUE', contacts, template: messageInput.value,
      ...intervalSettings, errorAction: errorActionInput.value, image, scheduledAt
    }, response => {
      startButton.disabled = false;
      if (chrome.runtime.lastError || !response?.ok) {
        showStatus(response?.error || chrome.runtime.lastError?.message || 'Could not start queue.', 'error');
        return;
      }
      renderStatus(scheduledAt ? 'Pengiriman dijadwalkan pada ' + new Date(scheduledAt).toLocaleString() + '.' : 'Pengiriman dimulai. WhatsApp Web akan dibuka di tab baru.');
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.whatscrmStatus) renderStatus(changes.whatscrmStatus.newValue);
  });

  renderStatus('Ready');
  loadLogs();
  loadTemplates();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.whatscrmLogs) renderLogs(changes.whatscrmLogs.newValue || []);
  });
});
