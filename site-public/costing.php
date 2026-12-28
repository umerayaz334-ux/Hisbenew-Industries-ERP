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
    storeFile($base,$input['rows']);
    finish(['ok'=>true]);
}
$now=time();
$ip=hash('sha256',$_SERVER['REMOTE_ADDR']);
$file="$dir/limits.json";
$limits=is_file($file)?json_decode(file_get_contents($file),true):[];
$limits=array_filter($limits,function($entry)use($now){return $entry[0]>$now-300;});
if (($limits[$ip][1]??0)>=5) finish([],429);
if (!password_verify((string)($input['pin']??''),'PIN_HASH')) {
    $limits[$ip]=[$now,($limits[$ip][1]??0)+1];
    storeFile($file,$limits);
    finish([],403);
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
    $state=['version'=>$state['version']+1,'values'=>(object)$values,'extra'=>$extra];
    storeFile($changes,$state);
    finish(['version'=>$state['version']]);
}
finish(['ready'=>true,'rows'=>json_decode(file_get_contents($base),true),'state'=>$state]);
