<?php
header('Cache-Control: no-store');
header('Content-Type: application/json');
function finish($data, $status=200) {
    http_response_code($status);
    echo json_encode($data);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) finish([],405);
if (($_SERVER['CONTENT_LENGTH'] ?? 0)>1500000) finish([],413);
$input=json_decode(file_get_contents('php://input'),true);
if (!is_array($input)) finish([],400);
$dir=__DIR__.'/.cuterex-report';
if (!is_dir($dir) && !mkdir($dir,0700)) finish([],503);
if (!is_file($dir.'/.htaccess') && !file_put_contents($dir.'/.htaccess', 'Require all denied')) finish([],503);
function storeFile($file,$data) {
    $tmp=$file.'.tmp';
    if (file_put_contents($tmp,json_encode($data))===false || !rename($tmp,$file)) finish([],503);
}
$lock=fopen("$dir/lock",'c');
if (!$lock || !flock($lock,LOCK_EX)) finish([],503);
$base="$dir/orders.json";
$changes="$dir/changes.json";
if (isset($input['sync'])) {
    if (!hash_equals('SYNC_HASH',hash('sha256',(string)$input['sync']))) finish([],403);
    if (count($input['rows']??[])!==34) finish([],400);
    if (isset($input['catalog'])) storeFile("$dir/catalog.json",$input['catalog']);
    storeFile($base,$input['rows']);
    finish(['ok'=>true]);
}
$now=time();
$cookie='__Host-CuterexCosting';
$sessionFile="$dir/sessions.json";
$sessions=is_file($sessionFile)?json_decode(file_get_contents($sessionFile),true):[];
$sessions=array_filter($sessions,function($expires)use($now){return $expires>$now;});
$token=hash('sha256',$_COOKIE[$cookie]??'');
$settings=['secure'=>true,'httponly'=>true,'samesite'=>'Strict','path'=>'/'];
if (isset($input['lock'])) {
    unset($sessions[$token]);
    storeFile($sessionFile,$sessions);
    setcookie($cookie,'',$settings+['expires'=>1]);
    finish(['locked'=>true]);
}
if (!isset($sessions[$token])) {
    if (!isset($input['pin'])) finish([],401);
    $ip=hash('sha256',$_SERVER['REMOTE_ADDR']);
    $file="$dir/limits.json";
    $limits=is_file($file)?json_decode(file_get_contents($file),true):[];
    $limits=array_filter($limits,function($entry)use($now){return $entry[0]>$now-300;});
    if (($limits[$ip][1]??0)>=5) finish([],429);
    if (!password_verify((string)$input['pin'],'PIN_HASH')) {
        $limits[$ip]=[$now,($limits[$ip][1]??0)+1];
        storeFile($file,$limits);
        finish([],403);
    }
    $value=bin2hex(random_bytes(32));
    $sessions[hash('sha256',$value)]=$now+28800;
    storeFile($sessionFile,$sessions);
    setcookie($cookie,$value,$settings);
}
if (isset($input['photo'])) {
    $id=$input['photo'];
    if (!is_string($id)||!preg_match('/^[0-9a-f]{64}$/D',$id)||!is_file("$dir/$id.bin")) finish([],404);
    header('Content-Type: image/jpeg');
    header('X-Content-Type-Options: nosniff');
    readfile("$dir/$id.bin");
    exit;
}
if (isset($input['jpeg'])) {
    $data=base64_decode($input['jpeg'],true);
    if (!$data || strlen($data)>300000) finish([],422);
    $size=@getimagesizefromstring($data);
    if (!$size||$size[2]!==IMAGETYPE_JPEG||max($size[0],$size[1])>1200) finish([],422);
    $id=hash('sha256',$data);
    if (!is_file("$dir/$id.bin")) {
        if (count(glob("$dir/*.bin"))>=500) finish([],413);
        if (!file_put_contents("$dir/$id.bin",$data)) finish([],503);
    }
    finish(['photo'=>$id]);
}
if (!is_file($base)) finish(['ready'=>false]);
$state=is_file($changes)?json_decode(file_get_contents($changes),true):['version'=>0,'values'=>(object)[],'extra'=>[]];
if (isset($input['save'])) {
    if ($input['version']!==$state['version']) finish([],409);
    $values=$input['save']['values']??null;
    $extra=$input['save']['extra']??null;
    if (!is_array($values)||!is_array($extra)||count($extra)>500) finish([],422);
    foreach ($values as $k=>$v) {
        if (!preg_match('/^[a-zA-Z0-9_-]{1,100}$/D',$k)||!is_numeric($v)||$v<0||$v>1e12) finish([],422);
    }
    foreach ($extra as $r) {
        foreach (['code','name','date','usd','key'] as $field) if (!is_string($r[$field]??null)||strlen($r[$field])>200) finish([],422);
        if (!is_numeric($r['usd']) || $r['usd']<0 || $r['usd']>1e9 || !preg_match('/^m[0-9]+$/D',$r['key'])) finish([],422);
    }
    $orders=$input['save']['orders']??null;
    $charges=$input['save']['charges']??null;
    if (!is_array($orders)||!is_array($charges)||count($charges)>500||count($orders)>600) finish([],422);
    foreach ($charges as $c) {
        if (!is_string($c['name']??null) || trim($c['name'])==='' || !array_key_exists('amount',$c)) finish([],422);
        // A description can be saved before its amount is known.
        if ($c['amount']!==null && (!is_numeric($c['amount']) || $c['amount']<0 || $c['amount']>1e9)) finish([],422);
    }
    foreach ($orders as $key=>$r) {
        if (!preg_match('/^[mp][0-9]+$/D',$key)) finish([],422);
        foreach (['code','name','date','usd'] as $field) if (!is_string($r[$field]??null)||strlen($r[$field])>300) finish([],422);
        if (!is_numeric($r['usd'])||$r['usd']<0||$r['usd']>1e9||!is_array($r['items']??null)) finish([],422);
        foreach ($r['items'] as $i) {
            if (!preg_match('/^[iu][a-f0-9-]+$/D',$i['id']??'')||!is_string($i['sku']??null)||!is_int($i['qty']??null)||$i['qty']<1||$i['qty']>100000) finish([],422);
        }
    }
    $state=['version'=>$state['version']+1,'values'=>(object)$values,'extra'=>$extra,'orders'=>(object)$orders,'charges'=>$charges];
    storeFile($changes,$state);
    finish(['version'=>$state['version']]);
}
finish(['ready'=>true,'rows'=>json_decode(file_get_contents($base),true),'state'=>$state,'catalog'=>is_file("$dir/catalog.json")?json_decode(file_get_contents("$dir/catalog.json"),true):[]]);
