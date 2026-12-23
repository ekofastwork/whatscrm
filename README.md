# WhatsCRM – Chrome Extension

WhatsCRM is a Manifest V3 Chrome extension for managing a contact list and preparing/sending personalized WhatsApp messages through WhatsApp Web.

## Requirements

- Google Chrome with Manifest V3 support
- An active WhatsApp Web session
- The PHP 8.4 + MySQL backend deployed at the API URL configured in `popup.js`

## Install in Chrome

1. Download this repository as a ZIP and extract it, or clone it:
   ```bash
   git clone https://github.com/ekofastwork/whatscrm.git
   ```
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the repository folder containing `manifest.json`.
5. Open WhatsApp Web and sign in.

## Use

1. Click the WhatsCRM extension icon.
2. Click **Fetch Contacts from Database**.
3. Enter a message template. Supported placeholders: `[Name]` and `[Company]`.
4. Set the interval in seconds (minimum 30 seconds).
5. Click **Start Sending**. The extension worker continues the queue even after the popup closes.
6. Click **Stop Sending** from the popup to stop the queue.

The extension opens WhatsApp Web and interacts with its current interface. WhatsApp can change its page structure at any time, so selectors may need maintenance. Review messages and use this tool only for contacts who have consented to receive them. Follow WhatsApp's terms and applicable messaging/privacy laws. Avoid unsolicited bulk messaging.

## Backend

The extension fetches contacts from:

`https://whatscrm-1ng2.ethiodeploy.app/api.php`

The API should return JSON with `status: "success"` and a `data` array. Each contact may contain `name`, `company` or `company_name`, and `phone` or `phone_number`.

The repository also contains `auth.php`, `db.php`, `api.php`, and `whatsapp_CRM.sql` for the PHP/MySQL backend. The extension itself does not run PHP or MySQL.

## Troubleshooting

- If contacts cannot load, verify that the backend is deployed and `api.php` returns valid JSON.
- If WhatsApp does not open, sign in to WhatsApp Web and reload the extension from `chrome://extensions`.
- If sending fails, reload WhatsApp Web. WhatsApp may have changed its UI selectors.
- Keep the interval at a reasonable value and respect recipient consent.

## License

See the repository's license file and upstream project terms before redistributing.
