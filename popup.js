document.addEventListener('DOMContentLoaded', function() {
  const fetchContactsBtn = document.getElementById('fetchContacts');
  const contactData = document.getElementById('contactData');
  const messageInput = document.getElementById('message');
  const intervalInput = document.getElementById('interval');
  const startButton = document.getElementById('startButton');
  const statusDiv = document.getElementById('status');

  let contacts = [];
  let currentIndex = 0;
  let isSending = false;

  fetchContactsBtn.addEventListener('click', async function() {
    try {
      const response = await fetch('https://whatscrm-1ng2.ethiodeploy.app/api.php');
      const data = await response.json();

      if (data.status === 'success') {
        contacts = data.data;
        contactData.value = contacts.map(contact =>
          `${contact.name},${contact.company},${contact.phone}`
        ).join('\n');
        showStatus('Contacts fetched successfully!', 'success');
      } else {
        showStatus('Error fetching contacts: ' + data.message, 'error');
      }
    } catch (error) {
      showStatus('Error connecting to database: ' + error.message, 'error');
    }
  });

  startButton.addEventListener('click', function() {
    if (isSending) {
      stopSending();
    } else {
      startSending();
    }
  });

  function startSending() {
    if (!messageInput.value.trim()) {
      showStatus('Please enter a message template', 'error');
      return;
    }

    if (contacts.length === 0) {
      showStatus('No contacts available', 'error');
      return;
    }

    isSending = true;
    startButton.textContent = 'Stop Sending';
    currentIndex = 0;
    sendNextMessage();
  }

  function stopSending() {
    isSending = false;
    startButton.textContent = 'Start Sending';
    showStatus('Sending stopped', 'success');
  }

  async function sendNextMessage() {
    if (!isSending || currentIndex >= contacts.length) {
      stopSending();
      return;
    }

    const contact = contacts[currentIndex];
    const message = messageInput.value
      .replace('[Name]', contact.name)
      .replace('[Company]', contact.company);

    try {
      if (!isValidPhoneNumber(contact.phone)) {
        showStatus(`Skipping invalid number for ${contact.name}`, 'error');
        currentIndex++;
        setTimeout(sendNextMessage, 1000);
        return;
      }

      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const currentTab = tabs[0];

      if (!currentTab.url.includes('web.whatsapp.com')) {
        await chrome.tabs.update(currentTab.id, { url: 'https://web.whatsapp.com' });
        await new Promise(resolve => setTimeout(resolve, 5000));
      }

      const whatsappUrl = `https://web.whatsapp.com/send?phone=${contact.phone}&text=${encodeURIComponent(message)}`;
      await chrome.tabs.update(currentTab.id, { url: whatsappUrl });
      await new Promise(resolve => setTimeout(resolve, 3000));

      const isNumberValid = await chrome.scripting.executeScript({
        target: { tabId: currentTab.id },
        function: () => {
          const invalidNumberMsg = document.querySelector('div[data-testid="invalid-number"]');
          return !invalidNumberMsg;
        }
      });

      if (!isNumberValid[0].result) {
        showStatus(`Skipping ${contact.name} - Number not on WhatsApp`, 'error');
        currentIndex++;
        setTimeout(sendNextMessage, 1000);
        return;
      }

      const sendResult = await chrome.scripting.executeScript({
        target: { tabId: currentTab.id },
        function: async () => {
          const maxAttempts = 30;
          let attempts = 0;

          while (attempts < maxAttempts) {
            const sendButton = document.querySelector('button[aria-label="Send"]');
            if (sendButton) {
              sendButton.click();
              return true;
            }
            await new Promise(resolve => setTimeout(resolve, 1000));
            attempts++;
          }
          return false;
        }
      });

      if (sendResult[0].result) {
        showStatus(`Message sent to ${contact.name}`, 'success');
      } else {
        showStatus(`Skipping ${contact.name} - Could not send message`, 'error');
      }

      currentIndex++;
      setTimeout(sendNextMessage, intervalInput.value * 1000);
    } catch (error) {
      showStatus(`Error with ${contact.name}: ${error.message}`, 'error');
      currentIndex++;
      setTimeout(sendNextMessage, 1000);
    }
  }

  function isValidPhoneNumber(phone) {
    return phone && phone.length >= 10 && /^[0-9+]+$/.test(phone);
  }

  function showStatus(message, type) {
    statusDiv.textContent = message;
    statusDiv.className = type;
  }
});
