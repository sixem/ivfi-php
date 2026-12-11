<?php
/* Load, validate and apply the configuration, then run authentication. */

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

/* Keep development logging enabled after loading external configuration. */
if(IVFI_DEV_SERVER) $config['debug'] = true;

/* Apply explicit debugging before validating the remaining settings (errors stay hidden otherwise). */
if(isset($config['debug']) && $config['debug'] === true)
{
  ini_set('display_errors', '1');
  ini_set('display_startup_errors', '1');
  error_reporting(E_ALL);
}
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
  '<link rel="preload" href="__IVFI_ASSET_PATH__assets/fonts/Inter-Regular-Latin.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" type="text/css" href="__IVFI_ASSET_PATH__css/style.css?bust=%s">',
  $bust
);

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
