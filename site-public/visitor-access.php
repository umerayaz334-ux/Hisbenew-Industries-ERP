<?php
// Only public HTML requests pass through this gate. ERP and assets stay separate.
const BLOCK_FILE = __DIR__ . '/.visitor-private/addresses.php';
const PREFIX = "<?php exit; ?>\n";
header('Cache-Control: private, no-store, max-age=0');
header('X-LiteSpeed-Cache-Control: no-cache');
header('X-Content-Type-Options: nosniff');

function address($input) {
    if (!is_string($input) || !filter_var($input, FILTER_VALIDATE_IP)) return null;
    $raw = inet_pton($input);
    if (strlen($raw) === 16 && substr($raw,0,12) === str_repeat(chr(0),10)."\xff\xff") $raw = substr($raw,12);
    return inet_ntop($raw);
}
function rules() {
    if (!is_file(BLOCK_FILE)) return [];
    $raw = file_get_contents(BLOCK_FILE);
    if (substr($raw,0,strlen(PREFIX)) !== PREFIX) return null;
    $data = json_decode(substr($raw, strlen(PREFIX)), true);
    return is_array($data) ? $data : null;
}
function reply($status, $body) {
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($body);
    exit;
}
function administrator() {
    $token = $_SERVER['HTTP_X_ERP_ACCESS'] ?? '';
    if (strlen($token)>2048 || !preg_match('/^([a-zA-Z0-9_-]+)\.[a-zA-Z0-9_-]+$/D',$token,$parts)) return false;
    // The subject only selects the account. The ERP validates this exact signed token.
    $claims = json_decode(base64_decode(strtr($parts[1],'-_','+/'),true),true);
    $id = $claims['sub'] ?? null;
    if (!is_string($id) || !ctype_digit($id)) return false;
    $ch = curl_init('https://api.hisbenew.com/users/'.$id);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>8, CURLOPT_CONNECTTIMEOUT=>4,
        CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$token, 'Cache-Control: no-cache', 'Accept: application/json']]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch,CURLINFO_HTTP_CODE);
    if (!$code || $code>=500) reply(503,['error'=>'ERP authorization unavailable. Try again.']);
    $user = json_decode($body,true);
    return $code===200 && (string)($user['id']??'')===$id && !empty($user['is_active']) &&
        ($user['role']==='super_admin' || ($user['role']==='admin' && ($user['tenant_slug']??'')==='hisbenew'));
}
$client = address($_SERVER['REMOTE_ADDR'] ?? '');
if ($_SERVER['REQUEST_METHOD']==='POST') {
    if (!administrator()) reply(403,['error'=>'Sign in as a Hisbenew administrator.']);
    $body = json_decode(file_get_contents('php://input',false,null,0,1024),true);
    $action = $body['action'] ?? '';
    if (!in_array($action,['list','block','unblock'],true)) reply(400,['error'=>'Unknown action.']);
    $ip = address($body['ip']??null);
    if ($action!=='list' && !$ip) reply(400,['error'=>'Invalid IP address.']);
    if ($action==='block' && ($client===$ip || !filter_var($ip,FILTER_VALIDATE_IP,FILTER_FLAG_NO_PRIV_RANGE|FILTER_FLAG_NO_RES_RANGE)))
        reply(400,['error'=>'Your own IP and private addresses cannot be blocked.']);
    $dir=dirname(BLOCK_FILE);
    if (!is_dir($dir) && !@mkdir($dir,0700) && !is_dir($dir)) reply(503,['error'=>'Storage unavailable.']);
    $lock=fopen($dir.'/lock','c');
    if (!$lock || !flock($lock, LOCK_EX)) reply(503,['error'=>'Storage busy.']);
    $list=rules();
    if ($list===null) reply(503,['error'=>'Cannot read blocked addresses.']);
    $session = $body['session'] ?? '';
    $key = is_string($session) && preg_match('/^visitor_[a-f0-9]{32}$/D',$session) ? hash('sha256',$session) : '';
    if ($action!=='list') {
        if ($action==='block') {
            $existing=$list[$ip]??null;
            $keys=is_array($existing)?$existing['sessions']:[];
            if ($key && !in_array($key,$keys,true)) $keys[]=$key;
            $list[$ip]=['at'=>time(),'sessions'=>$keys];
        }
        else unset($list[$ip]);
        $tmp=$dir.'/writing.php';
        $contents=PREFIX.json_encode($list);
        if (file_put_contents($tmp,$contents)!==strlen($contents) || !rename($tmp,BLOCK_FILE))
            reply(503,['error'=>'Could not save the change.']);
    }
    $entries=[];
    $linked=false;
    foreach ($list as $addr=>$rule) {
        $entries[$addr]=is_array($rule)?$rule['at']:$rule;
        if ($key && is_array($rule) && in_array($key,$rule['sessions'],true)) $linked=true;
    }
    arsort($entries);
    reply(200,['entries'=>$entries ?: (object)[], 'linked'=>$linked]);
}

header('Content-Type: text/html; charset=utf-8');
$list=rules() ?? [];
$blocked=$client && isset($list[$client]);
$check=($_GET['check']??'')==='1' && ($_SERVER['HTTP_X_VISITOR_CHECK']??'')==='1';
$key=$check?($_SERVER['HTTP_X_VISITOR_KEY']??''):($_COOKIE['__Host-hbview']??'');
if (is_string($key) && preg_match('/^[a-f0-9]{64}$/D',$key)) {
    foreach ($list as $rule) {
        if (is_array($rule) && in_array($key,$rule['sessions'],true)) {
            $blocked=true;
            if ($check) setcookie('__Host-hbview',$key,['path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict']);
            break;
        }
    }
}
if ($check) reply(200,['blocked'=>$blocked]);
if ($blocked || ($_GET['hb_maintenance']??'')==='1') {
    http_response_code(503);
    header('Retry-After: 3600');
    echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Under maintenance</title><style>body{display:grid;place-items:center;background:#171a1c;color:white;margin:0;min-height:100vh;font:16px system-ui}main{padding:32px}small{color:#ff945e;letter-spacing:2px}h1{font-size:clamp(32px,6vw,64px);margin:18px 0}p{color:#d0d5d8}</style><main><small>HISBENEW INDUSTRIES</small><h1>Under maintenance</h1><p>Please try again later.</p><a style="color:white" href="/">Try again</a></main></html>';
    exit;
}
readfile(__DIR__.'/index.html');
