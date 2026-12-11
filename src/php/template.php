<%
const defaultConfig = require('./config.php')
  .replace(/^<\?php\s+return\s+/, '').trim().replace(/;$/, '')
  .replace(/__IVFI_ASSET_PATH__/g, indexerPath);
%><?php
/**
 * <ivfi-php> [https://github.com/sixem/ivfi-php]
 *
 * @license  https://github.com/sixem/ivfi-php/blob/main/LICENSE GPL-3.0
 * @author   emy (sixem@github) <emy@five.sh>
 * @version  <%= version %>
 */

/**
 * [Configuration]
 * A more in-depth overview can be found here:
 * https://github.com/sixem/ivfi-php/blob/main/docs/config.md
 */

/* Used to bust the cache and to display footer version number */
$version = '<%= version %>';

$config = <%= defaultConfig %>;
<% if (typeof devServer !== 'undefined' && devServer) { %>/* Local dev server: enable existing PHP and browser diagnostics. */
$config['debug'] = true;
<% } %>

/* Keep startup/configuration failures private until debug is explicitly enabled. */
ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');

/* Buffer this response so a rendering failure cannot leave a partial 200 page. */
$responseBufferLevel = ob_get_level();
ob_start();

function respondToError($status, $error = NULL)
{
  global $config, $responseBufferLevel;

  while(ob_get_level() > $responseBufferLevel)
  {
    ob_end_clean();
  }

  http_response_code($status);
  header('Content-Type: text/html; charset=UTF-8');
  $messages = [400 => 'Bad Request', 403 => 'Forbidden', 404 => 'Not Found', 500 => 'Internal Server Error'];
  echo '<h3>' . $status . ' ' . $messages[$status] . '</h3>';

  if($error !== NULL)
  {
    if($status === 500)
    {
      /* Avoid logging trace arguments, which can contain configuration secrets. */
      error_log('IVFi: ' . get_class($error) . ': ' . $error->getMessage()
        . ' in ' . $error->getFile() . ':' . $error->getLine());
    }
    if(isset($config['debug']) && $config['debug'] === true)
    {
      echo '<pre>' . htmlspecialchars((string) $error,
        ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8') . '</pre>';
    }
  }
  exit;
}

set_exception_handler(function (Throwable $error) {
  respondToError(500, $error);
});

/* Any potential libraries and so on for extra features will appear here */
<%= buildInject.readmeSupport &&
  buildInject.readmeSupport.PARSEDOWN_LIBRARY ?
  buildInject.readmeSupport.PARSEDOWN_LIBRARY : null %>

/* Decode the path once, after separating the raw query string. */
define('CURRENT_URI', rawurldecode(explode('?', $_SERVER['REQUEST_URI'], 2)[0]));
if(strpos(CURRENT_URI, "\0") !== false) respondToError(400);
/* Define default configuration file */
define('CONFIG_FILE', basename(__FILE__, '.php') . '.config.php');
/* Define default dotfile name */
define('DOTFILE_NAME', '.ivfi');
/** Define script identifier */
define('SCRIPT_ID', '__IVFI_DATA__');
/* Define the base path of the Indexer */
define('BASE_PATH', isset($_SERVER['INDEXER_BASE_PATH'])
  ? $_SERVER['INDEXER_BASE_PATH']
  : dirname(__FILE__));

/* Check if cookie is set */
$client = isset($_COOKIE['IVFi']) ? $_COOKIE['IVFi'] : NULL;

/** Define the current theme */
$currentTheme = NULL;

/* Ignore malformed preferences instead of failing the page request. */
$client = is_string($client) ? json_decode($client, true) : NULL;
$validate = is_array($client);
if(!$validate) $client = NULL;

/** Define compact mode */
$compact = NULL;

/* Passed to any inject functions that are called from config */
$injectPassableData = [];

/* Set any additional CSS */
$additionalCss = "<%= additonalCss ? additonalCss.join('') : null %>";

/** Define themes array */
$themes = [
  'default' => [
    'path' => NULL
  ]
];

/**
 * Helper functions for the Indexer
 */ 
class Helpers
{
  /**
   * Checks if a string starts with a string
   *
   * @param String  $haystack  The string to match against
   * @param String  $needle    The string needle
   * 
   * @return Boolean
   */ 
  public static function startsWith($haystack, $needle)
  {
    return $needle === '' || strrpos($haystack, $needle, - strlen($haystack)) !== false;
  }

  /** Encodes plain text for HTML text nodes and quoted attribute values. */
  public static function escape($value)
  {
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
  }

  /**
   * Creates an HTML element with escaped text and attribute values.
   *
   * @param String  $tag          Element type
   * @param Array   $attributes   Element attributes
   * @param String  $text         Inner text
   * 
   * @return String
   */ 
  public static function createElement($tag, $attributes, $text = NULL)
  {
    return self::createElementHtml($tag, $attributes, self::escape($text));
  }

  /**
   * Creates an element containing trusted HTML (or trusted inline CSS/JS).
   * Escape dynamic text before composing this content. Attribute values are
   * still escaped here; tag and attribute names must be supplied by the caller.
   */
  public static function createElementHtml($tag, $attributes, $html = '')
  {
    /** Avoid using closing tags for these element types */
    $useClosing = !in_array($tag, [
      'link', 'meta'
    ]);

    $HTML = ('<' . $tag);

    foreach($attributes as $key => $value)
    {
      /* Attribute names cannot be escaped; reject malformed names instead. */
      if(!preg_match('/^[A-Za-z_:][A-Za-z0-9_:.-]*$/D', $key))
      {
        continue;
      }

      $HTML .= ($value === NULL || $value === '' || $value === false)
        ? (' ' . $key)
        : (' ' . $key . '="' . self::escape($value) . '"');
    }

    $HTML .= $useClosing
      ? ('>' . $html . '</' . $tag . '>')
      : ($html . '>');

    return $HTML;
  }

  /**
   * A realpath alternative that solves links by using
   * a string-based approach instead
   *
   * @param String  $input  A path
   * 
   * @return String
   */ 
  private static function removeDotSegments($input)
  {
    $output = '';

    while($input !== '')
    {
      if(($prefix = substr($input, 0, 3)) == '../'
        || ($prefix = substr($input, 0, 2)) == './')
      {
        $input = substr($input, strlen($prefix));
      } else if(($prefix = substr($input, 0, 3)) == '/./'
        || ($prefix = $input) == '/.')
      {
        $input = '/' . substr($input, strlen($prefix));
      } else if (($prefix = substr($input, 0, 4)) == '/../'
        || ($prefix = $input) == '/..')
      {
        $input = '/' . substr($input, strlen($prefix));
        $output = substr($output, 0, strrpos($output, '/'));
      } else if($input == '.' || $input == '..')
      {
        $input = '';
      } else {
        $pos = strpos($input, '/');
        if($pos === 0) $pos = strpos($input, '/', $pos+1);
        if($pos === false) $pos = strlen($input);
        $output .= substr($input, 0, $pos);
        $input = (string) substr($input, $pos);
      }
    }

    return $output;
  }

  /** Normalizes URL aliases for authentication without changing filesystem boundary checks. */
  public static function normalizeRequestPath($path)
  {
    if(DIRECTORY_SEPARATOR === '\\') $path = str_replace('\\', '/', $path);
    return self::removeDotSegments(preg_replace('#/+#', '/', $path));
  }

  /** Joins public URL paths without introducing filesystem separators. */
  public static function joinUrlPaths(...$parts)
  {
    return preg_replace('#/+#', '/', implode('/', array_filter($parts, static function ($part) {
      return $part !== '';
    })));
  }

  /**
   * Concentrates path components into a merged path
   *
   * @param String  ...$params   Path components
   * 
   * @return String
   */ 
  public static function joinPaths(...$params)
  {
    $paths = [];

    foreach($params as $param)
    {
      if($param !== '')
      {
        $paths[] = $param;
      }
    }

    return preg_replace('#/+#','/', join(DIRECTORY_SEPARATOR, $paths));
  }

  /**
   * Checks if a path is the base directory itself or a descendant.
   * 
   * Strict checking resolves symlinks; lexical checking only removes dot segments.
   *
   * @param String   $path          The path to check
   * @param String   $base          The base path
   * @param Boolean  $useRealpath   Whether to use realpath
   * 
   * @return Boolean
   */ 
  public static function isAboveCurrent($path, $base, $useRealpath = true)
  {
    if($path === '' || $base === '')
    {
      return false;
    }

    if($useRealpath)
    {
      $path = realpath($path);
      $base = realpath($base);
      if($path === false || $base === false)
      {
        return false;
      }
    }

    /* Windows accepts both separators; on Unix a backslash is a filename character. */
    if(DIRECTORY_SEPARATOR === '\\')
    {
      $path = str_replace('\\', '/', $path);
      $base = str_replace('\\', '/', $base);
    }

    if(!$useRealpath)
    {
      $path = self::removeDotSegments($path);
      $base = self::removeDotSegments($base);
      if($path === '' || $base === '')
      {
        return false;
      }
    }

    $path = rtrim($path, '/');
    $base = rtrim($base, '/');

    /* Appending the separator also preserves '/' as a valid base. */
    return $path === $base || self::startsWith($path, $base . '/');
  }

  /**
   * Adds a character to both sides of a string
   * 
   * If the string already ends or starts with the given
   * string, it will be ignored.
   *
   * @param String  $string   String to wrap around
   * @param String  $char     Character to prepend and append
   * 
   * @return String
   */ 
  public static function stringWrap($string, $char)
  {
    if($string[0] !== $char)
    {
      $string = ($char . $string);
    }
  
    if(substr($string, -1) !== $char)
    {
      $string = ($string . $char);
    }

    return $string;
  }

  /**
   * Reads a JSON file and returns the data
   *
   * @param String  $filePath   Path of the JSON file
   * 
   * @return String
   */ 
  public function readJson($filePath)
  {
    if(!file_exists($filePath))
    {
      return false;
    }

    $json = file_get_contents($filePath);

    if(!$json)
    {
      return false;
    }

    $data = json_decode($json, true);

    if(json_last_error() !== JSON_ERROR_NONE)
    {
      error_log('IVFi: Invalid JSON in ' . $filePath . ': ' . json_last_error_msg());
      
      return false;
    }

    return $data;
  }

  /**
   * Merges two sets of metadata arrays
   *
   * @param Array  $source   Source array
   * @param Array  $data     Priority array
   * 
   * @return String
   */ 
  public static function mergeMetadata(array $source, array $data)
  {
    $metadata = [];

    /** Iterate over and store current metadata */
    foreach($source as $item)
    {
        foreach($item as $key => $value)
        {
            if($key !== 'content') {
                /** Reset object if no content is present, or create on unexisting key */
                if((isset($item['content']) && $item['content'] === false)
                  || !array_key_exists($key, $metadata))
                {
                  $metadata[$key] = [];
                }

                $metadata[$key][$value] = $item['content'] ?? false;
            }
        }
    }

    /** Iterate over new metadata, overwrite when needed */
    foreach($data as $item)
    {
        $content = $item['content'] ?? false;

        foreach($item as $key => $value)
        {
            if($key !== 'content')
            {
                /** Reset object if no content is present, or create on unexisting key */
                if($content === false || !array_key_exists($key, $metadata))
                {
                  $metadata[$key] = [];
                }

                $metadata[$key][$value] = $content;
            }
        }
    }

    /** Create and return metadata array */
    $result = [];

    foreach($metadata as $property => $values)
    {
        foreach($values as $key => $content)
        {
            $item = [$property => $key];

            if($content)
            {
              $item['content'] = $content;
            }

            $result[] = $item;
        }
    }

    return $result;
  }
}

/** Authenticates a user with signed, short-lived Digest challenges. */
function authenticate($users, $realm, $secret)
{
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

/**
 * Extracts themes from a given path
 *
 * @param String   $basePath     The given base path of the script
 * @param String   $themesPath   A themes path relative to the base path
 * 
 * @return Array
 */ 
function getThemes($basePath, $themesPath)
{
  /* Returnable array */
  $themesPool = [];

  /* Create the absolute path of the directory to scan */
  $absDir = rtrim(Helpers::joinPaths($basePath, $themesPath), DIRECTORY_SEPARATOR);

  if(is_dir($absDir))
  {
    /** Iterates over the given path */
    foreach(scandir($absDir, SCANDIR_SORT_NONE) as $item)
    {
      /** Current iterated item (folder || file) */
      $itemPath = Helpers::joinPaths($absDir, $item);

      if($item[0] !== '.')
      {
        if(is_dir($itemPath))
        {
          /* The current item is assumed to be a theme directory */
          foreach(preg_grep('/^(' . $item . '|index)\.css$/', scandir(
            $itemPath, SCANDIR_SORT_NONE)
          ) as $theme)
          {
            if($theme[0] !== '.')
            {
              $themesPool[strtolower($item)] = [
                'path' => Helpers::joinUrlPaths($themesPath, $item, $theme)
              ];
              
              break;
            }
          }
        } else if(preg_match('~\.css$~', $item))
        {
          /* The current item is a single .CSS file */
          $themesPool[strtolower(basename($item, '.css'))] = [
            'path' => Helpers::joinUrlPaths($themesPath, $item)
          ];
        }
      }
    }

    return $themesPool;
  } else {
    return false;
  }
}

/** Fill named settings recursively; explicit lists replace the defaults in full. */
function mergeConfigDefaults(array $config, array $defaults, $path = '')
{
  foreach($defaults as $key => $value)
  {
    if(!isset($config[$key]))
    {
      $config[$key] = $value;
    } else if(is_array($value))
    {
      $setting = $path . $key;
      if(!is_array($config[$key]))
      {
        /* These settings also support scalar shorthand in existing configs. */
        if(($setting === 'format.date' && is_string($config[$key]))
          || ($setting === 'footer' && is_bool($config[$key]))) continue;
        throw new RuntimeException('Configuration setting "' . $setting . '" must be an array.');
      }
      if($value && array_keys($value) !== range(0, count($value) - 1))
      {
        $config[$key] = mergeConfigDefaults($config[$key], $value, $setting . '.');
      }
    }
  }
  return $config;
}

/* Embedded at build time so both PHP distributions remain self-contained. */
$defaults = <%= defaultConfig %>;
/* Preserve the external-config defaults for desktop dates and video extension order. */
$defaults['format']['date'][0] = 'm/d/y H:i';
$defaults['extensions']['video'] = ['webm', 'mp4', 'ogv', 'mov'];

/* Keep working-directory precedence, then support configs beside the script. */
foreach(array_unique([getcwd() ?: __DIR__, __DIR__]) as $configDirectory)
{
  foreach([CONFIG_FILE, '.' . CONFIG_FILE] as $configName)
  {
    $configPath = $configDirectory . DIRECTORY_SEPARATOR . $configName;
    if(file_exists($configPath))
    {
      if(!is_file($configPath) || !is_readable($configPath))
      {
        throw new RuntimeException('The configuration file must be a readable PHP file.');
      }
      $config = include($configPath);
      break 2;
    }
  }
}
if(!is_array($config))
{
  throw new RuntimeException('The configuration file must return an array.');
}

<% if (typeof devServer !== 'undefined' && devServer) { %>/* Keep development logging enabled after loading external configuration. */
$config['debug'] = true;
<% } %>
/* Apply explicit debugging before validating the remaining settings. */
ini_set('display_errors', isset($config['debug']) && $config['debug'] === true ? '1' : '0');
$config = mergeConfigDefaults($config, $defaults);
if(!in_array($config['directory_sizes']['source'], ['filesystem', 'processor'], true))
{
  throw new RuntimeException('directory_sizes.source must be filesystem or processor.');
}
$archiveConfig = $config['selection']['archive'];
if(!is_int($archiveConfig['request_delay_ms']) || $archiveConfig['request_delay_ms'] < 0
  || $archiveConfig['request_delay_ms'] > 2147483647)
{
  throw new RuntimeException('Configuration setting "selection.archive.request_delay_ms" must be an integer between 0 and 2147483647.');
}
$bufferLimit = $archiveConfig['buffer_limit_mib'];
if((!is_int($bufferLimit) && !is_float($bufferLimit)) || !is_finite($bufferLimit)
  || $bufferLimit < 0 || $bufferLimit > 8589934591)
{
  throw new RuntimeException('Configuration setting "selection.archive.buffer_limit_mib" must be a finite number between 0 and 8589934591.');
}
if($config['authentication'] !== false && !is_array($config['authentication']))
{
  throw new RuntimeException('Configuration setting "authentication" must be false or an array.');
}
if(isset($config['authentication']['users']) && is_array($config['authentication']['users'])
  && isset($config['authentication']['restrict']) && !is_string($config['authentication']['restrict']))
{
  throw new RuntimeException('Configuration setting "authentication.restrict" must be a regular expression string.');
}

/**
 * Call authentication function
 */
if(isset($config['authentication'])
  && $config['authentication']
  && is_array($config['authentication']))
{
  if(!isset($config['authentication']['secret']) || !is_string($config['authentication']['secret'])
    || !preg_match('/\A[0-9a-f]{64}\z/i', $config['authentication']['secret']))
  {
    throw new RuntimeException('Configuration setting "authentication.secret" must be a generated 64-character hexadecimal secret.');
  }

  /* If `users` key is an array, make way for it and check for restrictions */
  if(isset($config['authentication']['users']) &&
    is_array($config['authentication']['users']))
  {
    $isRestricted = true;

    /* A `restrict` key is set, check if it matches current path */
    if(isset($config['authentication']['restrict']) &&
      is_string($config['authentication']['restrict']))
    {
      /* Check both URL spellings so dot segments and duplicate slashes cannot bypass restrictions. */
      $isRestricted = false;
      $authPaths = [CURRENT_URI, Helpers::normalizeRequestPath(CURRENT_URI)];
      /* Include in-root symlink targets and filesystem aliases in restriction checks. */
      $authBase = realpath(BASE_PATH);
      $authTarget = realpath(Helpers::joinPaths(BASE_PATH, CURRENT_URI));
      if($authBase !== false && $authTarget !== false
        && Helpers::isAboveCurrent($authTarget, $authBase, false))
      {
        $resolvedPath = '/' . ltrim(substr($authTarget, strlen(rtrim($authBase, '/\\'))), '/\\');
        if(DIRECTORY_SEPARATOR === '\\') $resolvedPath = str_replace('\\', '/', $resolvedPath);
        $authPaths[] = $resolvedPath;
        if(is_dir($authTarget)) $authPaths[] = rtrim($resolvedPath, '/') . '/';
      }
      foreach(array_unique($authPaths) as $authPath)
      {
        $match = preg_match($config['authentication']['restrict'], $authPath);
        if($match === false)
        {
          throw new RuntimeException('Invalid authentication restriction expression.');
        }
        $isRestricted = $isRestricted || $match === 1;
      }
    }

    /* Restrict content if `restrict` filter matches successfully or it is unset */
    if($isRestricted)
    {
      authenticate($config['authentication']['users'], 'Restricted content.', $config['authentication']['secret']);
    }
  } else {
    /* Preserve shorthand user maps without treating the signing secret as a login. */
    $users = $config['authentication'];
    unset($users['secret']);
    authenticate($users, 'Restricted content.', $config['authentication']['secret']);
  }
}

/* Used to bust the cache (query-strings for js and css files) */
$bust = md5($config['debug'] ? time() : $version);

/* Default stylesheet output */
$baseStylesheet = sprintf(
  '<link rel="preload" href="<%= indexerPath %>assets/fonts/Inter-Regular-Latin.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" type="text/css" href="<%= indexerPath %>css/style.css?bust=%s">',
  $bust
);

/**
 * Set debugging
 */
if($config['debug'] === true)
{
  ini_set('display_errors', 1);
  ini_set('display_startup_errors', 1);
  error_reporting(E_ALL);
}

/**
 * Set footer data
 */
$footer = [
  'enabled' => is_array(
    $config['footer'])
      ? ($config['footer']['enabled'] ? true : false)
      : ($config['footer'] ? true : false)
];

/**
 * Set start time for page render calculations
 */
if($footer['enabled'])
{
  $render = microtime(true);
}

if($config['style']['themes']['path'])
{
  $config['style']['themes']['path'] = Helpers::stringWrap(
    $config['style']['themes']['path'], '/'
  );
}

if(!is_array($config['format']['date']))
{
  $config['format']['date'] = [is_string($config['format']['date'])
    ? $config['format']['date']
    : 'd/m/y H:i', 'd/m/y'
  ];
}

/**
 * Indexer Class
 */ 
class Indexer extends Helpers
{
  public $path;

  public $timestamp;

  private $exclude;

  private $client;

  private $format;

  private $filter;

  private $directorySizes;

  private $relative;

  private $pathPrepend;

  private $requested;

  private $types;

  private $allowDirectAccess;

  private $encodeAll;

  private $processor;

  private $debug;

  function __construct($path, $options = [])
  {
    /* Get requested path */
    $requested = rawurldecode(strpos($path, '?') !== false ? explode('?', $path)[0] : $path);

    /* Set relative path */
    if(isset($options['path']['relative'])
      && $options['path']['relative'] !== NULL)
    {
      $this->relative = $options['path']['relative'];
    } else {
      $this->relative = dirname(__FILE__);
    }

    /* Set encode all options */
    $this->encodeAll = $options['encode_all'] ? true : false;

    if(isset($options['path']['prepend'])
      && $options['path']['prepend'] !== NULL
      && strlen($options['path']['prepend']) >= 1)
    {
      $this->pathPrepend = ltrim(
        rtrim($options['path']['prepend'], '/'), '/'
      );
    } else {
      $this->pathPrepend = NULL;
    }

    /* Declare array for optional processing of data */
    $this->processor = [
      'item' => NULL
    ];

    /* Check for passed processing functions */
    if(isset($options['processor']) && is_array($options['processor']))
    {
      if(isset($options['processor']['item']))
      {
        $this->processor['item'] = $options['processor']['item'];
      }
    }

    /* Set remaining options/variables */
    $this->client = isset($options['client']) ? $options['client'] : NULL;
    $this->path = rtrim($this->joinPaths($this->relative, $requested), '/');
    $this->timestamp = time();
    $this->debug = $options['debug'];
    $this->directorySizes = $options['directory_sizes'];
    $this->allowDirectAccess = isset($options['allow_direct_access'])
      ? $options['allow_direct_access']
      : true;

    /* Is requested path a directory? */
    if(is_dir($this->path))
    {
      /* Check if the directory is above the base directory (or same level) */
      if(self::isAboveCurrent($this->path, $this->relative))
      {
        $this->requested = $requested;
      } else {
        /* Directory is below the base directory */
        if($options['path_checking'] === 'strict' || $options['path_checking'] !== 'weak')
        {
          throw new Exception(
            "requested path (is_dir) is below the public working directory. (mode: {$options['path_checking']})", 1
          );
        } else if($options['path_checking'] === 'weak')
        {
          /**
           * Weak mode permits external symlink targets only through paths
           * lexically inside the base directory, without resolving the links.
           */
          if(self::isAboveCurrent($this->path, $this->relative, false))
          {
            $this->requested = $requested;
          } else {
            /* Even the 'weak' check failed, throw an exception */
            throw new Exception(
              "requested path (is_dir) is below the public working directory. (mode: {$options['path_checking']})", 2
            );
          }
        }
      }
    } else {
      /* Is requested path a file (this can only be the Indexer as we don't have control over any other files)? */
      if(is_file($this->path))
      {
        /* If direct access is disabled, deny access */
        if($this->allowDirectAccess === false)
        {
          respondToError(403);
        } else {
          /* If direct access is allowed, show current directory of script (if it is above base directory) */
          $this->path = dirname($this->path);

          if(self::isAboveCurrent($this->path, $this->relative))
          {
            $this->requested = dirname($requested);
          } else {
            throw new Exception(
              'requested path (is_file) is below the public working directory.', 3
            );
          }
        }
      } else {
        /* If requested path is neither a file nor a directory */
        throw new Exception('invalid path. path does not exist.', 4);
      }
    }

    /* Set extension variables */
    if(isset($options['extensions']))
    {
      $this->types = [];

      foreach($options['extensions'] as $type => $value)
      {
        foreach($options['extensions'][$type] as $extension)
        {
          $this->types[strtolower($extension)] = $type;
        }
      }
    } else {
        $this->types = [
          'jpg' => 'image',
          'jpeg' => 'image',
          'gif' => 'image',
          'png' => 'image',
          'ico' => 'image',
          'svg' => 'image',
          'bmp' => 'image',
          'webp' => 'image',
          'webm' => 'video',
          'mp4' => 'video',
          'ogg' => 'video',
          'ogv' => 'video'
        ];
    }

    /* Set filter variables */
    if(isset($options['filter']) && is_array($options['filter']))
    {
      $this->filter = $options['filter'];
    } else {
      $this->filter = [
        'file' => false,
        'directory' => false
      ];
    }

    /* Set exclusion variables */
    if(isset($options['exclude']) && is_array($options['exclude']))
    {
      $this->exclude = $options['exclude'];
    } else {
      $this->exclude = false;
    }

    /* Set size format variables */
    if(isset($options['format']['sizes']) && $options['format']['sizes'] !== NULL)
    {
      $this->format['sizes'] = $options['format']['sizes'];
    } else {
      $this->format['sizes'] = [' B', ' KiB', ' MiB', ' GiB', ' TiB', ' PB', ' EB', ' ZB', ' YB'];
    }

    $this->format['date'] = $options['format']['date'];
  }

  /**
   * Handles pathing by taking any potential prepending into mind
   *
   * @param String    $path    A path
   * @param Boolean   $isDir   Whether the path should be treated as a directory
   * 
   * @return String
   */ 
  private function handlePathing($path, $isDir = true)
  {
    $path = ltrim(rtrim($path, '/'), '/');

    if($this->pathPrepend)
    {
      if(!empty($path))
      {
        $path = sprintf(
          '/%s/%s%s',
          $this->pathPrepend,
          $path,
          $isDir ? '/' : ''
        );
      } else {
        $path = '/' . $this->pathPrepend . '/';
      }
    } else {
      $path = ('/' . $path . (!empty($path) && $isDir ? '/' : ''));
    }

    return $path;
  }

  /**
   * Handles the construction of the rows for the files
   *
   * @param Array    $files    An array of files
   * 
   * @return Array
   */
  private function constructRowsFiles($files)
  {
    /** Rows (HTML) */
    $rows = [];

    /** Most recently modified directory */
    $mostRecentTimestamp = 0;

    /** Total size of all directories */
    $totalSize = 0;

    /* Iterate over the files, get and store data */
    foreach($files as $file)
    {
      $fileName = $file[1];
      $fileSize = $file['size'];
      $fileUrl = $file['url'];
      $fileType = $file['type'];
      $fileModified = $file['modified'];

      /** Append to total size */
      $totalSize = ($totalSize + $fileSize[0]);

      /** Set most recent timestamp if applicable */
      if($mostRecentTimestamp === 0
        || $fileModified[0] > $mostRecentTimestamp)
      {
        $mostRecentTimestamp = $fileModified[0];
      }

      /** File name anchor attributes */
      $anchorAttributes = [
        'href' => $this->handlePathing($fileUrl, false)
      ];

      /** Mark supported media for previews, filtering, and the gallery. */
      if(in_array($fileType[0], ['image', 'video', 'audio'], true))
      {
        $anchorAttributes['class'] = 'preview';
      }

      /** Create file name column */
      $tdFileName = parent::createElementHtml('td', [
        'data-raw' => $fileName
      ], parent::createElement(
        'a', $anchorAttributes, $fileName
      ));

      /** Create modified column */
      $tdModified = parent::createElementHtml('td', [
        'data-raw' => $fileModified[0]
      ], parent::createElementHtml('span', [], $fileModified[1]));

      /** Create size column */
      $tdSize = parent::createElement('td', [
        'data-raw' => $fileSize[0] === -1 ? 0 : $fileSize[0]
      ], $fileSize[1]);

      /** Create container and add to rows */
      $rows[] = parent::createElementHtml('tr', [
        'class' => 'file'
      ], $tdFileName . $tdModified . $tdSize);
    }

    return [
      'rows' => $rows,
      'totalSize' => $totalSize,
      'mostRecentTimestamp' => $mostRecentTimestamp
    ];
  }

  /**
   * Handles the construction of the rows for the directories
   *
   * @param Array    $fildirectorieses    An array of directories
   * 
   * @return Array
   */
  private function constructRowsDirectory($directories)
  {
    /** Rows (HTML) */
    $rows = [];

    /** Most recently modified directory */
    $mostRecentTimestamp = 0;

    /** Total size of all directories */
    $totalSize = 0;

    /* Iterate over the directories, get and store data */
    foreach($directories as $dir)
    {
      /** Directory URL */
      $url = $this->handlePathing($dir['url'], true);

      /** Directory size */
      $knownSize = $this->directorySizes['enabled'] && $dir['size'] !== null;
      $size = $knownSize ? self::getReadableFileSize($dir['size']) : '–';

      if($this->directorySizes['enabled'])
      {
        $totalSize = $totalSize === null || $dir['size'] === null ? null : $totalSize + $dir['size'];
      }

      /** Create directory name column */
      $tdDirectoryName = parent::createElementHtml('td', [
        'data-raw' => $dir[1]
      ], parent::createElement(
        'a', [
          'href' => $url
        ], '[' . $dir[1] . ']'
      ));

      /** Create modified column */
      $tdModified = parent::createElementHtml('td', [
        'data-raw' => $dir['modified'][0]
      ], parent::createElementHtml('span', [], $dir['modified'][1]));

      /** Create size column */
      $tdSize = parent::createElement('td', $knownSize
        ? ['data-raw' => $dir['size']]
        : [], $size
      );

      /** Create container and add to rows */
      $rows[] = parent::createElementHtml('tr', [
        'class' => 'directory'
      ], $tdDirectoryName . $tdModified . $tdSize);

      if(($mostRecentTimestamp === 0)
        || $dir['modified'][0] > $mostRecentTimestamp)
      {
        $mostRecentTimestamp = $dir['modified'][0];
      }
    }

    return [
      'rows' => $rows,
      'totalSize' => $totalSize,
      'mostRecentTimestamp' => $mostRecentTimestamp
    ];
  }

  /**
   * Gets file/directory information and constructs the HTML of the table.
   *
   * @param Boolean $sorting Whether to sort the items
   * @param Integer $sortItems What item types to sort
   * @param String $sortType What to sort by
   * @param Boolean $useMb Whether to use mb_* functions for sorting
   * @return Array
   */
  public function buildTable($sorting = false, $sortItems = 0, $sortType = 'modified', $useMb = false)
  {
    /* Bound cookie-supplied minutes before converting to seconds. */
    $timezoneOffset = $this->client['timezoneOffset'] ?? 0;
    if(!is_numeric($timezoneOffset) || $timezoneOffset < -1440 || $timezoneOffset > 1440)
    {
      $timezoneOffset = 0;
    }
    $timezone = ['offset' => -(int) $timezoneOffset * 60];

    /* Gets the current directory */
    $directory = self::getCurrentDirectory();

    /* Gets the files from the current path and filter them */
    $data = $this->handleFiles(self::getFiles(), ($directory === '/'));

    /** Parent variables */
    $parentDirectory = dirname($directory);
    $parentHref = $this->handlePathing($parentDirectory, true);

    if($this->pathPrepend)
    {
      $prependedCurrent = ltrim(
        rtrim($this->joinUrlPaths($this->pathPrepend, $directory), '/'), '/'
      );

      $prependedRoot = ltrim(
        rtrim($this->pathPrepend, '/'), '/'
      );

      if($prependedCurrent === $prependedRoot)
      {
        $steppedPath = dirname('/' . $prependedRoot . '/');
        $parentHref = str_replace(
          '\\\\', '\\', $steppedPath . (substr($steppedPath, -1) === '/' ? '' : '/')
        );
      }
    }

    /** Construct HTML */
    $HTML = parent::createElementHtml('tr', [
      'class' => 'parent'
    ], implode('', array_merge([
      parent::createElementHtml('td', [], parent::createElement('a', [
          'href' => $parentHref
        ], '[Parent Directory]'))
      ],
      array_fill(0, 2, parent::createElementHtml('td', [], parent::createElement(
        'span', [], '-'
      ))))
    ));

    /** Request data */
    $data += [
      'recent' => [
        'file' => 0,
        'directory' => 0
      ],
      'size' => [
        'total' => 0,
        'readable' => 'N/A'
      ]
    ];

    if($useMb === true
      && !function_exists('mb_strtolower'))
    {
      throw new RuntimeException('The mbstring extension is required when use_mbstring is enabled.');
    }

    /* Scanned basenames contain no slashes, so normalize their shared prefix once. */
    $urlPrefix = self::joinUrlPaths($this->requested, '/');

    /**
     * Iterate over the gathered directories and set their data
     */
    foreach($data['directories'] as &$item)
    {
      $modified = array_pop($item);
      list($dirPath, $dirName) = $item;

      /* We only need to set 'name' key if we're sorting by name */
      if($sortType === 'name')
      {
        $item['name'] = $useMb === true
          ? mb_strtolower($dirName, 'UTF-8')
          : strtolower($dirName);
      }

      /* Set directory data values */
      $item['modified'] = self::formatModified($modified, $timezone['offset']);
      $item['type'] = 'directory';
      $item['url'] = $urlPrefix . $dirName;
      $item['size'] = $this->directorySizes['enabled'] && $this->directorySizes['source'] === 'filesystem'
        ? ($this->directorySizes['recursive']
          ? self::getDirectorySizeRecursively($dirPath)
          : self::getDirectorySize($dirPath))
        : ($this->directorySizes['enabled'] ? null : 0);
    }
    unset($item);

    /**
     * Iterate over the gathered files and set their data
     */
    foreach($data['files'] as &$item)
    {
      $modified = array_pop($item);
      $size = array_pop($item);
      list($filePath, $fileName, $fileType) = $item;

      /* We only need to set 'name' key if we're sorting by name */
      if($sortType === 'name')
      {
        $item['name'] = $useMb === true
          ? mb_strtolower($fileName, 'UTF-8')
          : strtolower($fileName);
      }

      /* Set file data values */
      $item['type'] = $fileType;
      $item['size'] = self::formatSize($size);
      $item['modified'] = self::formatModified($modified, $timezone['offset']);
      $item['url'] = $urlPrefix . $fileName;

      /** Encode URL if `encode_all` is enabled */
      if($this->encodeAll)
      {
        $item['url'] = str_replace('?', '%3F', str_replace('#', '%23', $item['url']));
      }
    }

    unset($item);

    /* Pass data to processor if it is set */
    if($this->processor['item'])
    {
      $data = $this->processor['item']($data, $this);
    }

    foreach($data['directories'] as &$directory)
    {
      $bytes = $directory['size'] ?? null;
      if($bytes !== null && (!is_int($bytes) || $bytes < 0))
        throw new RuntimeException('Processor directory sizes must be non-negative integer bytes or null.');
      $directory['size'] = $bytes;
    }
    unset($directory);

    /* Sort items server-side */
    if($sorting)
    {
      if($sortItems === 0 || $sortItems === 1)
      {
        array_multisort(
          array_column($data['files'], $sortType),
          $sorting,
          $data['files']
        );
      }

      if($sortItems === 0 || $sortItems === 2)
      {
        if($sortType === 'size')
        {
          usort($data['directories'], static function ($a, $b) use ($sorting) {
            if($a['size'] === null || $b['size'] === null)
              return ($a['size'] === null) <=> ($b['size'] === null);
            return ($sorting === SORT_DESC ? -1 : 1) * ($a['size'] <=> $b['size']);
          });
        } else {
          array_multisort(
            array_column($data['directories'], $sortType),
            $sorting,
            $data['directories']
          );
        }
      }
    }

    /** Get directory rows data */
    $directoryRows = $this->constructRowsDirectory($data['directories']);

    /** Get file rows data */
    $fileRows = $this->constructRowsFiles($data['files']);

    /** Implode directory and files rows */
    $HTML .= (implode(PHP_EOL, $directoryRows['rows']) . implode(PHP_EOL, $fileRows['rows']));
  
    /** Set request data */
    $data['size']['total'] = ($directoryRows['totalSize'] === null ? null : $directoryRows['totalSize'] + $fileRows['totalSize']);
    $data['recent']['directory'] = $directoryRows['mostRecentTimestamp'];
    $data['recent']['file'] = $fileRows['mostRecentTimestamp'];

    /** Get readable size */
    $data['size']['readable'] = $data['size']['total'] === null ? '–' : self::getReadableFileSize($data['size']['total']);

    return [
      'contents' => $HTML,
      'data' => $data
    ];
  }

  /**
   * Gets the current files from set path
   */
  private function getFiles()
  {
    $files = scandir($this->path, SCANDIR_SORT_NONE);
    if($files === false)
    {
      throw new RuntimeException('Unable to read directory: ' . $this->path);
    }
    return $files;
  }

  /**
   * Gets the currently requested directory
   */
  public function getCurrentDirectory()
  {
    $requested = trim($this->requested);

    if($requested === '/'
      || $requested === '\\'
      || empty($requested))
    {
      return '/';
    } else {
      return preg_replace(
        '#/+#','/',
        $requested[strlen($requested) - 1] === '/'
          ? rtrim($requested, '/') . '/'
          : rtrim($requested, '/')
      );
    }
  }

  /**
   * Identifies file type by matching it against the extension arrays
   *
   * @param String    $filename     Filename
   * 
   * @return Array
   */ 
  private function getFileType($filename)
  {
    $extension = strtolower(ltrim(pathinfo($filename, PATHINFO_EXTENSION), '.'));

    return [isset($this->types[$extension])
      ? $this->types[$extension]
      : 'other', $extension
    ];
  }

  /**
   * Converts the current path into clickable anchors
   *
   * @param String    $path     URI public path
   * 
   * @return Array
   */ 
  public function makePathClickable($path)
  {
    $output = parent::createElement('a', [
      'href' => '/'
    ], '/');

	  $path = $this->handlePathing($path, true);

    $items = explode('/', ltrim($path, '/'));

    foreach($items as $i => $p)
    {
      $i++; $text = (($i !== 1 ? '/' : '') . $p);

      if($text === '/')
      {
        continue;
      }

      $output .= Helpers::createElement('a', [
        'href' => sprintf('/%s', implode(
          '/', array_slice($items, 0, $i)
        ))
      ], ($i === (count($items) - 1))
        ? rtrim($text, '/') . '/'
        : $text
      );
    }

    return $output;
  }

  /**
   * Formats a unix timestamp
   *
   * @param String    $format     String formatting
   * @param Integer   $stamp      Timestamp
   * @param Integer   $modifier   An integer that gets added to the timestamp
   * 
   * @return String
   */ 
  private function formatDate($format, $stamp, $modifier = 0)
  {
    return gmdate($format, $stamp + $modifier);
  }

  /**
   * Formats a file's last modified timestamp
   *
   * @param Integer   $stamp      Modification timestamp
   * @param Integer   $modifier   An integer that gets added to the timestamp
   * 
   * @return Array
   */ 
  private function formatModified($stamp, $modifier = 0)
  {
    if(count($this->format['date']) === 2)
    {
      $formatted = '<span data-view="desktop">' . parent::escape(self::formatDate(
        $this->format['date'][0], $stamp, $modifier
      )) . '</span><span data-view="mobile">' . parent::escape(self::formatDate(
        $this->format['date'][1], $stamp, $modifier
      )) . '</span>';
    } else {
      /* Both branches return safe HTML for the date-column wrapper. */
      $formatted = parent::escape(self::formatDate(
        $this->format['date'][0], $stamp, $modifier
      ));
    }

    return [$stamp, $formatted];
  }

  /**
   * Reads and returns potential filters from a dotfile
   *
   * @param Array    $file       Dotfile array
   * 
   * @return Array
   */ 
  private function getDotFileFilters($file)
  {
    /** Regular expressions */
    $expDirs = []; $expFiles = [];

    /** Handles ignored files */
    if(isset($file['ignore']) && is_array($file['ignore']))
    {
      $ignored = [];

      foreach($file['ignore'] as $expression)
      {
        if(!$expression || empty($expression))
        {
          continue;
        }

        /** Escape string and convert it to a wildcard expression */
        $regex = str_replace(
          '\*', '.*', preg_quote($expression, '/')
        ) . '$';

        array_push($ignored, $regex);
      }

      if(count($ignored) > 0)
      {
        /** Create group expression */
        array_push($expDirs, '/^(?!' . (
          implode('|', $ignored)
        ) . ').*$/');

        /** Create group expression */
        array_push($expFiles, '/^(?!' . (
          implode('|', $ignored)
        ) . ').*$/');
      }
    }

    /** Handles exluded extensions */
    if(isset($file['exclude']) && is_array($file['exclude']))
    {
      foreach($file['exclude'] as $extension)
      {
        if(!$extension || empty($extension))
        {
          continue;
        }

        /**
         * It may be better to not use regular expressions when excluding
         * certain extensions, however, with the current setup, streamlining
         * the process is easier since we are already doing the same thing
         * with the `ignore` feature.
         * 
         * In the future, this can be changed to use a simple `endsWith` check or
         * incorporated into the actual extension matching used when doing exclusion
         * through the config.
         */
        array_push(
          $expFiles, '/^(?!' . ('.*\.' . $extension) . '$).*$/'
        );
      }
    }

    return [
      'ignore' => [
        'file' => $expFiles,
        'directory' => $expDirs
      ]
    ];
  }

  /**
   * Filters a set of gathered files
   *
   * @param Array     $files    Array of files
   * @param Boolean   $isBase   Whether or not the current path is the base path
   * 
   * @return Array
   */ 
  private function handleFiles($files, $isBase)
  {
    /* Gets the filename of this script */
    $scriptName = basename(__FILE__);

    $data = array(
      'files' => array(),
      'directories' => array(),
      'readme' => NULL,
      'dotFile' => NULL
    );

    /* Read directory filters before processing the entries. */
    if(in_array(DOTFILE_NAME, $files, true))
    {
      $data['dotFile'] = $this->readJson(
        $this->joinPaths($this->path, DOTFILE_NAME)
      );
    }

    /* Normalize filters once so each entry uses the same matching loop. */
    $usedFilters = [];
    foreach(['directory', 'file'] as $type)
    {
      $filters = $this->filter[$type] ?? false;
      $usedFilters[$type] = is_array($filters)
        ? $filters
        : (is_string($filters) ? [$filters] : []);
    }

    /** Get extra filters */
    $dotFilters = $data['dotFile']
      ? $this->getDotFileFilters($data['dotFile'])
      : [];

    if(isset($dotFilters['ignore']))
    {
      foreach(['directory', 'file'] as $type)
      {
        foreach($dotFilters['ignore'][$type] as $filter)
        {
          $usedFilters[$type][] = $filter;
        }
      }
    }

    foreach($files as $file)
    {
      if($file[0] === '.') continue;

      $filePath = $this->path . '/' . $file;
      /* Follow symlink targets once; skip vanished entries and broken links. */
      $stat = @stat($filePath);
      if($stat === false) continue;
      $isDirectory = ($stat['mode'] & 0170000) === 0040000;

      if(!$isDirectory && $file === 'README.md')
      {
        $data['readme'] = $filePath;
      }

      if($isBase && $file === ($isDirectory ? 'indexer' : $scriptName)) continue;

      $type = $isDirectory ? 'directory' : 'file';
      $filterName = $isDirectory ? $file . '/' : $file;
      foreach($usedFilters[$type] as $filter)
      {
        if(!preg_match($filter, $filterName)) continue 2;
      }

      /* Temporary metadata is consumed before sorting or invoking processors. */
      if($isDirectory)
      {
        $data['directories'][] = [$filePath, $file, $stat['mtime']];
      } else {
        $fileType = $this->getFileType($file);
        if($this->exclude && in_array($fileType[1], $this->exclude)) continue;
        $data['files'][] = [$filePath, $file, $fileType, $stat['size'], $stat['mtime']];
      }
    }

    return $data;
  }

  /**
   * Formats a file size
   *
   * @param Integer  $bytes  File size in bytes
   * 
   * @return Array
   */ 
  private function formatSize($bytes)
  {
    $size = ($bytes < 0 ? -1 : $bytes);

    return array($size, self::getReadableFileSize($size));
  }

  /**
   * Gets the size of a directory
   *
   * @param String   $path   File path
   * 
   * @return Integer
   */ 
  private function getDirectorySize($path, $recursive = false)
  {
    $size = 0;
    $entries = @scandir($path, SCANDIR_SORT_NONE);
    if($entries === false) return null;
    foreach($entries as $name)
    {
      // Hidden entries and symlinks are excluded consistently in both modes.
      if($name[0] === '.') continue;
      $file = $this->joinPaths($path, $name);
      $stat = @lstat($file);
      if($stat === false) return null;
      $type = $stat['mode'] & 0170000;
      if($type === 0120000) continue;
      if($type === 0040000)
      {
        if(!$recursive) continue;
        $bytes = $this->getDirectorySize($file, true);
      } else {
        if($type !== 0100000) continue;
        $bytes = $stat['size'];
      }
      if($bytes === null || $bytes < 0 || $bytes > PHP_INT_MAX - $size) return null;
      $size += $bytes;
    }
    return $size;
  }

  private function getDirectorySizeRecursively($path)
  {
    return $this->getDirectorySize($path, true);
  }

  /**
   * Converts bytes to a readable file size
   *
   * @param Integer   $bytes      File size in bytes
   * @param Integer   $decimals   # of decimals in the readable output
   * 
   * @return String
   */ 
  private function getReadableFileSize($bytes, $decimals = 1)
  {
    if($bytes === 0)
    {
      return '0' . $this->format['sizes'][0];
    }

    $base = log($bytes, 1024);
    $floored = floor($base);
    $value = pow(1024, $base - $floored);

    if($value >= 100)
    {
      $decimals = 0;
    }

    return round($value, $decimals) . $this->format['sizes'][$floored];
  }
}

/** Define (and get) cookie array */
$cookies = array(
  'readme' => array(
    'toggled' => isset($client['readme']['toggled'])
      ? $client['readme']['toggled']
      : true
  ),
  'sorting' => array(
    'row' => $validate
      ? (isset($client['sort']['row'])
        ? $client['sort']['row']
        : NULL)
      : NULL,
    'ascending' => $validate
      ? (isset($client['sort']['ascending'])
        ? $client['sort']['ascending']
        : NULL)
      : NULL
  )
);

/* Override the config value if the cookie value is set */
if($validate && isset($client['style']['compact'])
  && $client['style']['compact'])
{
  $config['style']['compact'] = $client['style']['compact'];
}

/* Set sorting settings */
$sorting = array(
  'enabled' => $config['sorting']['enabled'],
  'order' => $config['sorting']['order'],
  'types' => $config['sorting']['types'],
  'sort_by' => strtolower($config['sorting']['sort_by'])
);

if($cookies['sorting']['row'] !== NULL)
{
  switch(intval($cookies['sorting']['row']))
  {
    case 0: $sorting['sort_by'] = 'name'; break;
    case 1: $sorting['sort_by'] = 'modified'; break;
    case 2: $sorting['sort_by'] = 'size'; break;
    case 3: $sorting['sort_by'] = 'type'; break;
  }
}

if($cookies['sorting']['ascending'] !== NULL)
{
  $sorting['order'] = (boolval($cookies['sorting']['ascending']) === true
    ? SORT_ASC
    : SORT_DESC
  );
}

/** Enable client-side sorting if it's set */
if($cookies['sorting']['ascending'] !== NULL
  || $cookies['sorting']['row'] !== NULL)
{
  $sorting['enabled'] = true;
}

/* Get `INDEXER_PREPEND_PATH` if set */
if(isset($_SERVER['INDEXER_PREPEND_PATH']))
{
  $prependPath = $_SERVER['INDEXER_PREPEND_PATH'];
} else {
  $prependPath = '';
}

try
{
  /* Call class with options set */
  $indexer = new Indexer(
      $_SERVER['REQUEST_URI'],
      [
          'path' => [
            'relative' => BASE_PATH,
            'prepend' => $prependPath
          ],
          'format' => [
            'date' => isset($config['format']['date']) 
              ? $config['format']['date']
              : NULL,
            'sizes' => isset($config['format']['sizes'])
              ? $config['format']['sizes']
              : NULL
          ],
          'directory_sizes' => $config['directory_sizes'],
          'client' => $client,
          'filter' => $config['filter'],
          'exclude' => $config['exclude'],
          'extensions' => $config['extensions'],
          'path_checking' => strtolower($config['path_checking']),
          'processor' => $config['processor'],
          'encode_all' => $config['encode_all'],
          'debug' => $config['debug'],
          'allow_direct_access' => $config['allow_direct_access']
      ]
  );
} catch (Exception $e) {
  /* These codes belong to the existing constructor's path checks only. */
  $statuses = [1 => 403, 2 => 403, 3 => 403, 4 => 404];
  respondToError(isset($statuses[$e->getCode()]) ? $statuses[$e->getCode()] : 500, $e);
}

/* Get directory data */
$table = $indexer->buildTable(
  $sorting['enabled'] ? $sorting['order'] : false,
  $sorting['enabled'] ? $sorting['types'] : 0,
  $sorting['enabled'] ? strtolower($sorting['sort_by']) : 'modified',
  $sorting['enabled'] ? $config['sorting']['use_mbstring'] : false
);

/** Get the fetched data from the request */
$data = $table['data'];

/** Calculate total items */
$itemsTotal = (count($data['files']) + count($data['directories']));

/* Check if performance mode depends on item count */
if(is_int($config['performance']))
{
  $config['performance'] = $itemsTotal >= $config['performance'];
}

/* Set some data like file count etc */
$counts = [
    'files' => count($data['files']),
    'directories' => count($data['directories'])
];

if($config['style']['themes']['path'])
{
  $themesPool = getThemes(BASE_PATH, $config['style']['themes']['path']);

  if($themesPool
    && is_array($themesPool)
    && count($themesPool) > 0)
  {
    $themes = array_merge($themes, $themesPool);
  }
}

if(count($themes) > 0)
{
  /* Check if client has a custom theme already set */
  if(is_array($client)
    && isset($client['style']['theme']) && is_string($client['style']['theme'])
    && isset($themes[$client['style']['theme']]))
  {
    $currentTheme = $client['style']['theme'] ? $client['style']['theme'] : NULL;
  /* Check for a default theme */
  } else if(isset($config['style']['themes']['default']))
  {
    $defaultTheme = strtolower($config['style']['themes']['default']);

    if($defaultTheme && isset($themes[$defaultTheme]))
    {
      $currentTheme = $defaultTheme;
    }
  }
}

/* Apply compact mode if that is set */
$compact = (is_array($client) && isset($client['style']['compact']))
  ? $client['style']['compact']
  : $config['style']['compact'];

if(is_array($config['style']['css']['additional']))
{
  foreach($config['style']['css']['additional'] as $key => $value)
  {
    $selector = $key; $values = '';

    foreach($value as $key => $value)
    {
      $values .= sprintf('%s:%s;', $key, rtrim($value, ';'));
    }

    $additionalCss .= sprintf('%s{%s}', $selector, $values);
  }
} else if(is_string($config['style']['css']['additional']))
{
  $additionalCss .= str_replace(
    '"', '\"', $config['style']['css']['additional']
  );
}

/* Alternative stylesheet output for when single-page is enabled */
if($config['single_page'])
{
  /* Check if `navigateType` is set */
  if($_SERVER['REQUEST_METHOD'] === 'POST' && 
    isset($_POST['navigateType']) && $_POST['navigateType'] === 'dynamic')
  {
    /* Set a header to identify the response on the client side */
    header('navigate-type: dynamic');

    $stylePath = $indexer->joinPaths(BASE_PATH, '<%= indexerPath %>', '/css/style.css');

    if(file_exists($stylePath))
    {
      $styleData = file_get_contents($stylePath);

      /* If any additional CSS is set, merge that with this output */
      if(!empty($additionalCss))
      {
        $styleData .= (' ' . $additionalCss);
        $additionalCss = '';
      }

      $baseStylesheet = Helpers::createElementHtml('style', [
        'type' => 'text/css'
      ], $styleData);
    }
  }
}

if($config['inject'])
{
  /* Current path */
  $injectPassableData['path'] = $indexer->getCurrentDirectory();
  /* Get file and directory counts */
  $injectPassableData['counts'] = $counts;
  /* Get directory size */
  $injectPassableData['size'] = $data['size'];
  /* Pass config values */
  $injectPassableData['config'] = $config;
}

/**
 * Gets the inject options
 *
 * @param String   $key   Inject key (`head`, `body` or `footer`)
 * 
 * @return String
 */ 
$getInjectable = function($key) use ($config, $injectPassableData)
{
  if($config['inject'] && array_key_exists($key, $config['inject']))
  {
    if($config['inject'][$key])
    {
      return is_string($config['inject'][$key])
        ? $config['inject'][$key]
        : (is_callable($config['inject'][$key])
          ? $config['inject'][$key]($injectPassableData)
          : '');
    }
  }

  return '';
};

/**
 * Builds the header for the page
 *
 * @param Array     $config           Configuration values
 * @param Indexer   $indexer          Indexer class
 * @param String    $baseStylesheet   Base stylesheet
 * @param String    $currentTheme     Selected theme
 * @param Array     $themes           Themes array
 * @param Array     $metadata         Metadata array
 * @param String    $bust             Cache-busting string
 * @param String    $additionalCss    String of additional CSS
 * @param function  $getInjectable    Function to get injectable values
 * 
 * @return Array
 */ 
function buildHeader(
  $config,
  $indexer,
  $baseStylesheet,
  $currentTheme,
  $themes,
  $metadata,
  $bust,
  $additionalCss,
  $getInjectable
)
{
  /** Create header array and construct title */
  $header = [Helpers::createElement(
    'title', [], sprintf(
      $config['format']['title'],
      $indexer->getCurrentDirectory()
    )
  )];

  /** Construct metadata */
  foreach($metadata as &$meta)
  {
    $header[] = Helpers::createElement('meta', $meta);
  }

  /** Construct header icon */
  $header[] = Helpers::createElement('link', [
    'rel' => 'shortcut icon',
    'href' => !empty($config['icon']['path']) ? $config['icon']['path'] : '<%= require('../assets/favicon.webp') %>',
    'type' => !empty($config['icon']['path']) ? $config['icon']['mime'] : 'image/webp'
  ], NULL);

  /** Add base stylesheet link */
  $header[] = $baseStylesheet;

  /** Add current theme stylesheet */
  if($currentTheme && strtolower($currentTheme) !== 'default'
    && isset($themes[$currentTheme]))
  {
    $header[] = Helpers::createElement('link', [
      'rel' => 'stylesheet',
      'type' => 'text/css',
      'href' => sprintf(
        '%s?bust=%s', $themes[$currentTheme]['path'], $bust
      )
    ]);
  }

  /** Construct script linking */
  $header[] = Helpers::createElement('script', [
    'type' => 'text/javascript',
    'defer' => NULL,
    'src' => sprintf('<%= indexerPath %>main.js?bust=%s', $bust)
  ]);

  /** Additional stylesheets */
  if(!empty($additionalCss))
  {
    $header[] = Helpers::createElementHtml('style', [
      'type' => 'text/css'
    ],  $additionalCss);
  }

  /** Injectable headers */
  $additionalHeaders = $getInjectable('head');

  if($additionalHeaders)
  {
    $header[] = $additionalHeaders;
  }

  return $header;
}

/**
 * Builds the footer for the page
 *
 * @param Float     $renderTime       Render time
 * @param Array     $config           Configuration values
 * @param String    $version          Current version
 * 
 * @return String
 */ 
function constructFooter($renderTime, $config, $version)
{
  $footerHtml = [
    Helpers::createElementHtml('div', [
      'class' => 'currentPageInfo'
    ], sprintf('Generated in %s', Helpers::createElement('span', [
      'class' => 'generationTime'
    ], rtrim(rtrim(number_format($renderTime * 1000, 2, '.', ''), '0'), '.') . ' ms')))
  ];

  if($config['credits'] !== false)
  {
    $footerHtml[] = Helpers::createElementHtml('div', [
      'class' => 'referenceGit'
    ], implode('',  [
      Helpers::createElement('a', [
        'target' => '_blank',
        'href' => 'https://github.com/sixem/ivfi-php/'
      ], 'IVFi'),
      Helpers::createElement('span', [], $version)
    ]));
  }

  return sprintf(
    '<div class="bottom">%s</div>', implode('', $footerHtml)
  );
}

/**
 * Creates the top-bar file/directory counts
 *
 * @param Integer  $modified   Most recently modified item
 * @param Integer  $count      Item count
 * @param String   $sString    Singular string
 * @param String   $pString    Plural string
 * 
 * @return String
 */ 
function generateCountSpan($modified, $count, $sString, $pString)
{
  $attributes = ['data-count' => $pString];

  if($count === 0)
  {
    $attributes['hidden'] = NULL;
  }

  if($modified)
  {
    $attributes['data-raw'] = $modified;
  }

  return Helpers::createElement('span', $attributes, sprintf(
    '%s %s', $count, ($count === 1 ? $sString : $pString)
  ));
}

/**
 * Creates the JS config object
 *
 * @param Array     $config      Configuration values
 * @param Array     $sorting     Sorting settings
 * @param Integer   $timestamp   Timestamp
 * @param String    $bust        Cache-busting string
 * @param Array     $theme       An array containg a pool and a selected theme
 * 
 * @return String
 */ 
function constructJsConfig($config, $sorting, $timestamp, $bust, $theme)
{
  /**
   * [Extract themes and options values]
   * 
   * Using list deconstruction here would be better, but
   * it's not supported in PHP 7.0, and dropping support
   * for a single feature isn't really worth it.
   * 
   * If for some reason we drop support for it in the
   * future, this should then be changed to use list deconstruction:
   * 
   * @see https://www.php.net/manual/en/function.list.php#refsect1-function.list-changelog
   */

  $preview = $config['preview'];
  $gallery = $config['gallery'];
  $extensions = $config['extensions'];

  $themePool = $theme['pool'];
  $themeCurrent = $theme['current'];

  /** Construct JS configuration */
  $jsConfig = [
    'bust' => $bust,
    'singlePage' => $config['single_page'],
    'selection' => [
      'enabled' => $config['selection']['enabled'] !== false,
      'archive' => [
        'requestDelayMs' => $config['selection']['archive']['request_delay_ms'],
        'bufferLimitMib' => $config['selection']['archive']['buffer_limit_mib']
      ]
    ],
    'preview' => [
      'enabled' => $preview['enabled'],
      'hoverDelay' => $preview['hover_delay'],
      'cursorIndicator' => $preview['cursor_indicator'],
    ],
    'sorting' => [
      'enabled' => $sorting['enabled'],
      'types' => $sorting['types'],
      'sortBy' => strtolower($sorting['sort_by']),
      'order' => $sorting['order'] === SORT_ASC ? 'asc' : 'desc',
      'directorySizes' => $config['directory_sizes']['enabled']
    ],
    'gallery' => [
      'enabled' => $gallery['enabled'],
      'reverseOptions' => $gallery['reverse_options'],
      'scrollInterval' => $gallery['scroll_interval'],
      'listAlignment' => $gallery['list_alignment'],
      'fitContent' => $gallery['fit_content'],
      'imageSharpen' => $gallery['image_sharpen']
    ],
    'extensions' => [
      'image' => $extensions['image'],
      'video' => $extensions['video'],
      'audio' => $extensions['audio']
    ],
    'style' => [
      'themes' => [
        'path' => $config['style']['themes']['path'],
        'pool' => $themePool,
        'set' => $themeCurrent ? $themeCurrent : 'default'
      ],
      'compact' => $config['style']['compact']
    ],
    'format' => array_intersect_key(
      $config['format'], array_flip(['sizes', 'date', 'title'])
    ),
    'encodeAll' => $config['encode_all'],
    'performance' => $config['performance'],
    'timestamp' => $timestamp,
    'debug' => $config['debug'],
    'mobile' => false
  ];

  /* JSON is embedded in a script element, not an HTML text node. */
  return json_encode($jsConfig, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
}

/** Set metadata behavior */
$metadataBehavior = $data['dotFile']['metadataBehavior'] ?? 'overwrite';
$metadataBehavior = is_string($metadataBehavior)
  && $metadataBehavior === 'replace' ? 'replace' : 'overwrite';

/** Merge metadata using config and potential dotfile contents */
if($metadataBehavior === 'replace'
  && isset($data['dotFile']['metadata'])
  && is_array($data['dotFile']['metadata']))
{
  /** Replace metadata */
  $metadata = $data['dotFile']['metadata'];
} else {
  /** Overwrite metadata */
  $metadata = Helpers::mergeMetadata(
    isset($config['metadata'])
      && is_array($config['metadata'])
        ? $config['metadata']
        : [],
    isset($data['dotFile']['metadata'])
      && is_array($data['dotFile']['metadata'])
        ? $data['dotFile']['metadata']
        : []
  );
}

/**
 * Set default metadata values
 * 
 * These can be overwritten by the dotfile or the config
 * 
 * Order of priorty: Dotfile > Config > Default
 */
if($metadataBehavior === 'overwrite')
{
  $metadata = Helpers::mergeMetadata([
    [
      'charset' => 'utf-8'
    ],
    [
      'name' => 'viewport',
      'content' => 'width=device-width, initial-scale=1'
    ]
  ], $metadata);
}

/** Build header */
$header = buildHeader(
  $config,
  $indexer,
  $baseStylesheet,
  $currentTheme,
  $themes,
  $metadata,
  $bust,
  $additionalCss,
  $getInjectable
);

/** Create JS configuration */
$jsConfig = constructJsConfig(
  $config, $sorting, $indexer->timestamp, $bust, [
    'pool' => $themes,
    'current' => $currentTheme
  ]
);
?>
<!DOCTYPE HTML>
<html lang="en">
  <head>
    <script>
      /* Hide the native scrollbar before the deferred bundle runs; restore it if setup fails. */
      (function(root) {
        root.classList.add('overlayScrollbarPending');
        document.addEventListener('DOMContentLoaded', function() {
          if(root !== document.documentElement || !root.classList.contains('overlayScrollbarPending')) return;
          root.classList.remove('overlayScrollbarPending', 'overlayScrollArea');
          var track = document.querySelector('body > .overlayScrollbar');
          if(track) track.remove();
        });
      })(document.documentElement);
    </script>
    <?=implode(PHP_EOL . '    ', $header) . PHP_EOL;?>
  </head>

  <body class="rootDirectory<?=$compact ? ' compact' : ''?><?=!$footer['enabled'] ? ' pb' : ''?>" is-loading<?=$config['performance'] ? ' optimize' : '';?> root>
    <?=$getInjectable('body');?>
    <div class="topBar">
        <div class="topActions" role="group" aria-label="Directory actions"></div>
        <div class="directoryInfo">
          <div class="directorySummary">
            <span data-count="size"><?=Helpers::escape($data['size']['readable']);?></span><span class="itemCounts"<?=$itemsTotal === 0 ? ' hidden' : '';?>> (<?=generateCountSpan(
              $data['recent']['file'], $counts['files'], 'file', 'files'
            );?><span class="countSeparator"<?=$counts['files'] === 0 || $counts['directories'] === 0 ? ' hidden' : '';?>>, </span><?=generateCountSpan(
              $data['recent']['directory'], $counts['directories'], 'directory', 'directories'
            );?>)</span>
          </div>
        </div>
    </div>

    <div class="path">Index of <?=$indexer->makePathClickable($indexer->getCurrentDirectory());?></div>
    <%= buildInject.readmeSupport &&
      buildInject.readmeSupport.DISPLAY_SNIPPET ?
      buildInject.readmeSupport.DISPLAY_SNIPPET : null %>

    <div class="tableContainer">
      <table>
      <thead>
        <tr>
          <th>
            <span sortable="true" data-tooltip="Sort by filename">Filename</span>
            <span class="sortingIndicator"></span>
          </th>

          <th>
            <span sortable="true" data-tooltip="Sort by modification date">Modified</span>
            <span class="sortingIndicator"></span>
          </th>

          <th>
            <span sortable="true" data-tooltip="Sort by filesize">Size</span>
            <span class="sortingIndicator"></span>
          </th>
        </tr>
      </thead>

      <?=$table['contents'];?>

      </table>
    </div>

    <?=$footer['enabled'] ? (constructFooter(
      (microtime(true) - $render), $config, $version)
    ) : '';?>

    <div class="filterContainer" id="directory-filter" role="search" aria-label="Search current directory" style="display: none;">
      <div class="filterField">
        <input type="text" id="directory-filter-input" name="filter" spellcheck="false" autocomplete="off" aria-describedby="directory-filter-status directory-filter-hint" placeholder="Search files…" value="">
        <span class="filterStatus" id="directory-filter-status" role="status" aria-atomic="true"></span>
      </div>
      <p class="filterHint" id="directory-filter-hint">Press <kbd class="filterShortcut">Ctrl</kbd> <kbd>F</kbd> again for browser search</p>
    </div>

    <!-- [https://github.com/sixem/ivfi-php/ — The image and video friendly indexer]  -->  

    <script id="<?=SCRIPT_ID;?>" type="application/json"><?=$jsConfig;?></script>

    <script type="text/javascript">function getScrollbarWidth(){const e=document.createElement("div");e.style.visibility="hidden",e.style.overflow="scroll",e.style.msOverflowStyle="scrollbar",document.body.appendChild(e);const t=document.createElement("div");e.appendChild(t);const l=e.offsetWidth-t.offsetWidth;return e.parentNode.removeChild(e),l};document.documentElement.style.setProperty('--scrollbar-width', getScrollbarWidth() + 'px');</script>
    <?=$getInjectable('footer');?>
  </body>
</html><?php ob_end_flush(); ?>
