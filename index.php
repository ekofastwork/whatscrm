<?php
header('Content-Type: application/json; charset=utf-8');
echo json_encode([
    'status' => 'ok',
    'service' => 'WhatsCRM API',
    'message' => 'Backend is running. Use /auth.php and /api.php.'
]);
