<?php
/**
 * API commandes Osteria Del Padre (OVH / PHP + JSON).
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

const KITCHEN_PIN = '1984';
const DATA_FILE = __DIR__ . '/data/orders.json';
const TOKENS_FILE = __DIR__ . '/data/tokens.json';

function ensure_data_dir(): void {
    $dir = dirname(DATA_FILE);
    if (!is_dir($dir)) {
        mkdir($dir, 0755, true);
    }
    if (!file_exists(DATA_FILE)) {
        file_put_contents(DATA_FILE, json_encode(['nextNumber' => 1, 'orders' => []], JSON_PRETTY_PRINT));
    }
    if (!file_exists(TOKENS_FILE)) {
        file_put_contents(TOKENS_FILE, json_encode(new stdClass()));
    }
}

function read_store(): array {
    ensure_data_dir();
    $raw = file_get_contents(DATA_FILE);
    $data = json_decode($raw ?: '{}', true);
    if (!is_array($data)) {
        $data = [];
    }
    if (!isset($data['orders']) || !is_array($data['orders'])) {
        $data['orders'] = [];
    }
    if (!isset($data['nextNumber'])) {
        $data['nextNumber'] = 1;
    }
    return $data;
}

function write_store(array $store): void {
    ensure_data_dir();
    $fp = fopen(DATA_FILE, 'c+');
    if (!$fp) {
        throw new RuntimeException('Impossible d’écrire les commandes');
    }
    try {
        flock($fp, LOCK_EX);
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        fflush($fp);
        flock($fp, LOCK_UN);
    } finally {
        fclose($fp);
    }
}

function read_tokens(): array {
    ensure_data_dir();
    $raw = file_get_contents(TOKENS_FILE);
    $data = json_decode($raw ?: '{}', true);
    return is_array($data) ? $data : [];
}

function write_tokens(array $tokens): void {
    ensure_data_dir();
    file_put_contents(TOKENS_FILE, json_encode($tokens));
}

function json_out($data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function body_json(): array {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw ?: '{}', true);
    return is_array($data) ? $data : [];
}

function get_bearer(): string {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (stripos($header, 'Bearer ') === 0) {
        return trim(substr($header, 7));
    }
    return trim((string)($_GET['token'] ?? ''));
}

function require_kitchen(): string {
    $token = get_bearer();
    $tokens = read_tokens();
    $exp = $tokens[$token] ?? null;
    if (!$token || !$exp || time() > (int)$exp) {
        if ($token && isset($tokens[$token])) {
            unset($tokens[$token]);
            write_tokens($tokens);
        }
        json_out(['error' => 'Code cuisine requis'], 401);
    }
    return $token;
}

function public_order(array $order): array {
    return [
        'id' => $order['id'],
        'number' => (int)$order['number'],
        'status' => $order['status'],
        'type' => $order['type'],
        'payment' => $order['payment'] ?? 'sur_place',
        'customer' => $order['customer'],
        'items' => $order['items'],
        'note' => $order['note'] ?? '',
        'total' => (float)$order['total'],
        'createdAt' => (int)$order['createdAt'],
        'updatedAt' => (int)$order['updatedAt'],
    ];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = $_GET['__path'] ?? '';
$path = '/' . trim((string)$path, '/');
if ($path === '/') {
    $uri = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
    if (preg_match('#/api(/.*)?$#', $uri, $m)) {
        $path = $m[1] ?: '/';
    }
}

// CORS preflight
if ($method === 'OPTIONS') {
    header('Access-Control-Allow-Methods: GET, POST, PATCH, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    json_out(['ok' => true]);
}

try {
    if ($path === '/health' && $method === 'GET') {
        json_out(['ok' => true, 'db' => 'json']);
    }

    if ($path === '/kitchen/login' && $method === 'POST') {
        $pin = trim((string)(body_json()['pin'] ?? ''));
        if ($pin !== KITCHEN_PIN) {
            json_out(['error' => 'Code incorrect'], 401);
        }
        $token = bin2hex(random_bytes(24));
        $tokens = read_tokens();
        $tokens[$token] = time() + 12 * 3600;
        write_tokens($tokens);
        json_out(['token' => $token, 'expiresInHours' => 12]);
    }

    if ($path === '/kitchen/logout' && $method === 'POST') {
        $token = get_bearer();
        $tokens = read_tokens();
        unset($tokens[$token]);
        write_tokens($tokens);
        json_out(['ok' => true]);
    }

    if ($path === '/kitchen/check' && $method === 'GET') {
        $token = get_bearer();
        $tokens = read_tokens();
        $exp = $tokens[$token] ?? null;
        json_out(['ok' => (bool)($token && $exp && time() <= (int)$exp)]);
    }

    if ($path === '/orders/stream' && $method === 'GET') {
        require_kitchen();
        // SSE léger + heartbeat ; le front recharge aussi via polling de secours
        header('Content-Type: text/event-stream; charset=utf-8');
        header('Cache-Control: no-cache');
        header('X-Accel-Buffering: no');
        @ini_set('zlib.output_compression', '0');
        @ini_set('output_buffering', 'off');
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        echo "event: hello\ndata: " . json_encode(['ok' => true]) . "\n\n";
        flush();
        $lastMtime = @filemtime(DATA_FILE) ?: 0;
        $start = time();
        while (time() - $start < 25) {
            clearstatcache(true, DATA_FILE);
            $mtime = @filemtime(DATA_FILE) ?: 0;
            if ($mtime > $lastMtime) {
                $lastMtime = $mtime;
                $store = read_store();
                foreach (array_reverse($store['orders']) as $order) {
                    if (($order['status'] ?? '') === 'termine' || ($order['status'] ?? '') === 'annule') {
                        continue;
                    }
                    echo "event: order\ndata: " . json_encode(public_order($order), JSON_UNESCAPED_UNICODE) . "\n\n";
                }
                flush();
            } else {
                echo ": ping\n\n";
                flush();
            }
            sleep(2);
        }
        exit;
    }

    if ($path === '/orders' && $method === 'GET') {
        require_kitchen();
        $store = read_store();
        $orders = array_map('public_order', $store['orders']);
        if (($_GET['active'] ?? '') === '1') {
            $orders = array_values(array_filter(
                $orders,
                static fn($o) => !in_array($o['status'], ['termine', 'annule'], true)
            ));
        }
        usort($orders, static fn($a, $b) => $b['createdAt'] <=> $a['createdAt']);
        json_out(['orders' => $orders]);
    }

    if (preg_match('#^/orders/(\d+)$#', $path, $m) && $method === 'GET') {
        $num = (int)$m[1];
        $store = read_store();
        foreach ($store['orders'] as $order) {
            if ((int)$order['number'] === $num) {
                json_out(['order' => public_order($order)]);
            }
        }
        json_out(['error' => 'Commande introuvable'], 404);
    }

    if ($path === '/orders' && $method === 'POST') {
        $body = body_json();
        $type = $body['type'] ?? '';
        $items = is_array($body['items'] ?? null) ? $body['items'] : [];
        $customer = is_array($body['customer'] ?? null) ? $body['customer'] : [];

        if (!in_array($type, ['emporter', 'livraison', 'surplace'], true)) {
            json_out(['error' => 'Type de commande invalide'], 400);
        }
        if (!$items) {
            json_out(['error' => 'Panier vide'], 400);
        }
        if (!trim((string)($customer['name'] ?? ''))) {
            json_out(['error' => 'Nom requis'], 400);
        }
        if (!trim((string)($customer['phone'] ?? ''))) {
            json_out(['error' => 'Téléphone requis'], 400);
        }
        if ($type === 'livraison' && !trim((string)($customer['address'] ?? ''))) {
            json_out(['error' => 'Adresse requise pour la livraison'], 400);
        }

        $cleanItems = [];
        foreach ($items as $it) {
            if (!is_array($it) || empty($it['name']) || (int)($it['qty'] ?? 0) <= 0) {
                continue;
            }
            $cleanItems[] = [
                'id' => (string)($it['id'] ?? ''),
                'name' => mb_substr((string)$it['name'], 0, 80),
                'desc' => mb_substr((string)($it['desc'] ?? ''), 0, 160),
                'qty' => min(99, max(1, (int)$it['qty'])),
                'unitPrice' => round((float)($it['unitPrice'] ?? 0), 2),
                'note' => mb_substr((string)($it['note'] ?? ''), 0, 120),
            ];
        }
        if (!$cleanItems) {
            json_out(['error' => 'Articles invalides'], 400);
        }

        $total = round(array_reduce(
            $cleanItems,
            static fn($s, $it) => $s + $it['unitPrice'] * $it['qty'],
            0.0
        ), 2);

        $now = (int)(microtime(true) * 1000);
        $store = read_store();
        $number = (int)$store['nextNumber'];
        $order = [
            'id' => 'ord_' . $now . '_' . bin2hex(random_bytes(3)),
            'number' => $number,
            'status' => 'nouvelle',
            'type' => $type,
            'payment' => 'sur_place',
            'customer' => [
                'name' => mb_substr(trim((string)$customer['name']), 0, 60),
                'phone' => mb_substr(trim((string)$customer['phone']), 0, 30),
                'address' => mb_substr(trim((string)($customer['address'] ?? '')), 0, 160),
            ],
            'items' => $cleanItems,
            'note' => mb_substr(trim((string)($body['note'] ?? '')), 0, 300),
            'total' => $total,
            'createdAt' => $now,
            'updatedAt' => $now,
        ];
        $store['orders'][] = $order;
        $store['nextNumber'] = $number + 1;
        write_store($store);
        json_out(['order' => public_order($order)], 201);
    }

    if (preg_match('#^/orders/(\d+)/status$#', $path, $m) && $method === 'PATCH') {
        require_kitchen();
        $num = (int)$m[1];
        $status = body_json()['status'] ?? '';
        $allowed = ['nouvelle', 'preparation', 'pret', 'termine', 'annule'];
        if (!in_array($status, $allowed, true)) {
            json_out(['error' => 'Statut invalide'], 400);
        }
        $store = read_store();
        $found = null;
        foreach ($store['orders'] as &$order) {
            if ((int)$order['number'] === $num) {
                $order['status'] = $status;
                $order['updatedAt'] = (int)(microtime(true) * 1000);
                $found = $order;
                break;
            }
        }
        unset($order);
        if (!$found) {
            json_out(['error' => 'Commande introuvable'], 404);
        }
        write_store($store);
        json_out(['order' => public_order($found)]);
    }

    json_out(['error' => 'Route introuvable', 'path' => $path], 404);
} catch (Throwable $e) {
    json_out(['error' => $e->getMessage() ?: 'Erreur serveur'], 500);
}
