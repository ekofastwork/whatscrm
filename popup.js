document.addEventListener('DOMContentLoaded', async () => {
  const fetchButton = document.getElementById('fetchContacts');
  const contactData = document.getElementById('contactData');
  const messageInput = document.getElementById('message');
  const intervalInput = document.getElementById('interval');
  const startButton = document.getElementById('startButton');
  const statusDiv = document.getElementById('status');
  const logList = document.getElementById('logList');
  const clearLogsButton = document.getElementById('clearLogs');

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
    const csv = '\\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\\r\\n');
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
        ? 'Stop Sending'
        : queue && queue.index < queue.contacts.length
          ? 'Lanjutkan Antrean'
          : 'Start Sending';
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

  function readManualContacts() {
    const lines = contactData.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const parsed = [];
    const invalid = [];
    lines.forEach((line, index) => {
      const columns = parseCsvLine(line);
      if (index === 0 && /^name$/i.test(columns[0] || '')) return;
      if (columns.length < 3 || !columns[2]) {
        invalid.push(index + 1);
        return;
      }
      parsed.push({
        name: columns[0] || '',
        company: columns[1] || '',
        phone: columns.slice(2).join(',').replace(/[\s()-]/g, '')
      });
    });
    if (invalid.length) throw new Error('Baris ' + invalid.join(', ') + ' tidak valid. Format: Nama,Perusahaan,Nomor HP.');
    if (!parsed.length) throw new Error('Masukkan minimal satu kontak: Nama,Perusahaan,Nomor HP.');
    return parsed;
  }

  fetchButton.addEventListener('click', async () => {
    fetchButton.disabled = true;
    showStatus('Loading contacts…');
    try {
      const response = await fetch('https://whatscrm-1ng2.ethiodeploy.app/api.php');
      if (!response.ok) throw new Error('Server returned HTTP ' + response.status);
      const data = await response.json();
      if (data.status !== 'success' || !Array.isArray(data.data)) throw new Error(data.message || 'Unexpected API response.');
      const contacts = data.data.map(item => ({
        name: item.name || '',
        company: item.company ?? item.company_name ?? '',
        phone: String(item.phone ?? item.phone_number ?? '')
      }));
      contactData.value = contacts.map(c =>
        [c.name, c.company, c.phone].map(v => String(v).includes(',') ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(',')
      ).join('\n');
      showStatus(contacts.length + ' contacts loaded. You can edit this list manually.', 'success');
    } catch (error) {
      showStatus('Database fetch gagal: ' + error.message + '. Kontak tetap bisa dimasukkan manual.', 'error');
    } finally {
      fetchButton.disabled = false;
    }
  });

  startButton.addEventListener('click', async () => {
    const current = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (current?.queue?.running) {
      await chrome.runtime.sendMessage({ type: 'STOP_QUEUE' });
      renderStatus('Sending stopped.');
      return;
    }

    const hasPausedQueue = current?.queue && current.queue.index < current.queue.contacts.length;
    if (hasPausedQueue) {
      startButton.disabled = true;
      chrome.runtime.sendMessage({ type: 'RESUME_QUEUE', interval: intervalInput.value }, response => {
        startButton.disabled = false;
        if (chrome.runtime.lastError || !response?.ok) {
          showStatus(response?.error || chrome.runtime.lastError?.message || 'Tidak bisa melanjutkan antrean.', 'error');
          return;
        }
        renderStatus('Melanjutkan antrean. Batas atas interval acak: ' + Math.max(5, Number(intervalInput.value) || 30) + ' detik (acak mulai 5 detik).');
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

    startButton.disabled = true;
    chrome.runtime.sendMessage({
      type: 'START_QUEUE',
      contacts,
      template: messageInput.value,
      interval: intervalInput.value
    }, response => {
      startButton.disabled = false;
      if (chrome.runtime.lastError || !response?.ok) {
        showStatus(response?.error || chrome.runtime.lastError?.message || 'Could not start queue.', 'error');
        return;
      }
      renderStatus('Sending started. WhatsApp Web will open in a tab.');
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.whatscrmStatus) renderStatus(changes.whatscrmStatus.newValue);
  });

  renderStatus('Ready');
  loadLogs();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.whatscrmLogs) renderLogs(changes.whatscrmLogs.newValue || []);
  });
});
