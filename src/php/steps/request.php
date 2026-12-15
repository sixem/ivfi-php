<?php
/* Request state: path constants, client preferences cookie and page defaults. */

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
if(!is_array($client)) $client = NULL;

/** Define compact mode */
$compact = NULL;

/* Passed to any inject functions that are called from config */
$injectPassableData = [];

/** Define themes array */
$themes = [
  'default' => [
    'path' => NULL
  ]
];
