<?php
require_once __DIR__ . '/db.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

try {
    $pdo = getDatabaseConnection();
    $stmt = $pdo->query("SELECT name, company, phone FROM contacts WHERE phone IS NOT NULL");
    $contacts = $stmt->fetchAll();

    $formattedContacts = array_map(static function ($contact) {
        return [
            'name' => $contact['name'],
            'company_name' => $contact['company'] ?? '',
            'phone_number' => $contact['phone']
        ];
    }, $contacts);

    echo json_encode(['status' => 'success', 'data' => $formattedContacts]);
} catch (Throwable $e) {
    error_log($e->__toString());
    http_response_code(500);
    echo json_encode([
        'status' => 'error',
        'message' => 'Database connection failed. Check the MySQL addon and imported tables.'
    ]);
}
