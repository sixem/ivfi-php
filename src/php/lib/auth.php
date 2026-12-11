<?php
/* HTTP Digest authentication with signed, short-lived nonces. */

/** Parses a Digest `Authorization` header; returns false if it is malformed or incomplete. */
function http_digest_parse($text)
{
  /* Protect against missing data */
  $neededParts = [
    'nonce' => 1,
    'nc' => 1,
    'cnonce' => 1,
    'qop' => 1,
    'username' => 1,
    'uri' => 1,
    'response' => 1
  ];

  $data = [];
  $offset = 0;
  $length = strlen($text);
  $pattern = <<<'DIGEST_PATTERN'
~\G[ \t]*([a-zA-Z][a-zA-Z0-9_-]*)[ \t]*=[ \t]*("(?:[^"\\\r\n]|\\[^\r\n])*"|[^\s,"=]+)[ \t]*(,|$)~
DIGEST_PATTERN;

  while($offset < $length)
  {
    if(!preg_match($pattern, $text, $match, 0, $offset)) return false;
    $offset += strlen($match[0]);
    $key = strtolower($match[1]);
    if(isset($data[$key]) || ($match[3] === ',' && $offset === $length)) return false;
    $value = $match[2];
    $data[$key] = $value[0] === '"'
      ? preg_replace('~\\\\(.)~s', '$1', substr($value, 1, -1))
      : $value;
    unset($neededParts[$key]);
  }

  return $neededParts ? false : $data;
}

/** Authenticates a user with signed, short-lived Digest challenges. */
function authenticate($users, $realm, $secret)
{
  $key = hex2bin($secret);
  $signNonce = static function ($payload) use ($realm, $key) {
    return hash_hmac('sha256', "ivfi-digest\n" . $realm . "\n" . $payload, $key);
  };
  $challenge = static function ($stale = false) use ($realm, $signNonce) {
    $payload = time() . ':' . bin2hex(random_bytes(16));
    $nonce = $payload . ':' . $signNonce($payload);
    http_response_code(401);
    header('WWW-Authenticate: Digest realm="' . $realm . '",qop="auth",nonce="' . $nonce
      . '",opaque="' . md5($realm) . '"' . ($stale ? ',stale=true' : ''));
    header('Cache-Control: no-store');
    exit('401 Unauthorized');
  };

  if(empty($_SERVER['PHP_AUTH_DIGEST'])) $challenge();

  /* Get digest data */
  $data = http_digest_parse($_SERVER['PHP_AUTH_DIGEST']);

  /* Deny access if data is invalid or username is unset */
  if(!$data || !isset($users[$data['username']]) || $data['qop'] !== 'auth'
    || $data['nonce'] === '' || $data['cnonce'] === '' || $data['uri'] === ''
    || !preg_match('/^[0-9a-f]{8}$/iD', $data['nc']) || $data['nc'] === '00000000'
    || (isset($data['realm']) && $data['realm'] !== $realm)
    || (isset($data['algorithm']) && strcasecmp($data['algorithm'], 'MD5') !== 0)
    || !preg_match('/^[0-9a-f]{32}$/iD', $data['response']))
  {
    $challenge();
  }

  /* Authenticate the timestamp before using it to decide whether a nonce expired. */
  if(!preg_match('/\A([0-9]{1,10}):([a-f0-9]{32}):([a-f0-9]{64})\z/', $data['nonce'], $nonce)
    || !hash_equals($signNonce($nonce[1] . ':' . $nonce[2]), $nonce[3])
    || (int) $nonce[1] > time())
  {
    $challenge();
  }

  /* Only server configuration can authorize a rewritten authentication target. */
  $requestTarget = $_SERVER['REQUEST_URI'];
  if(!empty($_SERVER['INDEXER_PREPEND_PATH']))
  {
    $requestTarget = rtrim($_SERVER['INDEXER_PREPEND_PATH'], '/') . '/' . ltrim($requestTarget, '/');
  }
  if($data['uri'] !== $requestTarget)
  {
    respondToError(400);
  }

  $a1 = md5($data['username'] . ':' . $realm . ':' . $users[$data['username']]);
  $a2 = md5($_SERVER['REQUEST_METHOD'] . ':' . $data['uri']);

  $validResponse = md5($a1 . ':' . $data['nonce'] . ':' . $data['nc'] . ':' . $data['cnonce'] . ':' . $data['qop'] . ':' . $a2);

  /* Deny access if data can't be verified */
  if(!hash_equals($validResponse, strtolower($data['response'])))
  {
    $challenge();
  }

  /* A stale challenge lets clients retry without prompting for credentials again. */
  if(time() - (int) $nonce[1] >= 300) $challenge(true);
}
