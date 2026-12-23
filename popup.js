document.addEventListener('DOMContentLoaded', async () => {
  const fetchButton = document.getElementById('fetchContacts');
  const contactData = document.getElementById('contactData');
  const messageInput = document.getElementById('message');
  const intervalInput = document.getElementById('interval');
  const startButton = document.getElementById('startButton');
  const statusDiv = document.getElementById('status');
  let contacts = [];

  function showStatus(message, type = '') {
    statusDiv.textContent = message;
    statusDiv.className = type;
  }

  function renderStatus(status) {
    showStatus(status || 'Ready');
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, response => {
      if (chrome.runtime.lastError || !response?.ok) return;
      const running = Boolean(response.queue?.running);
      startButton.textContent = running ? 'Stop Sending' : 'Start Sending';
    });
  }

  fetchButton.addEventListener('click', async () => {
    fetchButton.disabled = true;
    showStatus('Loading contacts…');
    try {
      const response = await fetch('https://whatscrm-1ng2.ethiodeploy.app/api.php');
      if (!response.ok) throw new Error(`Server returned HTTP ${response.status}`);
      const data = await response.json();
      if (data.status !== 'success' || !Array.isArray(data.data)) {
        throw new Error(data.message || 'Unexpected API response.');
      }
      contacts = data.data.map(item => ({
        name: item.name || '',
        company: item.company ?? item.company_name ?? '',
        phone: String(item.phone ?? item.phone_number ?? '')
      }));
      contactData.value = contacts.map(c => `${c.name},${c.company},${c.phone}`).join('\n');
      showStatus(`${contacts.length} contacts loaded.`, 'success');
    } catch (error) {
      showStatus(`Could not load contacts: ${error.message}`, 'error');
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
    if (!contacts.length) {
      showStatus('Load contacts from the database first.', 'error');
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
});
