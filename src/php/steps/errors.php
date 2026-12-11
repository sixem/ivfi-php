<?php
/* Error handling: hide errors until debug is enabled and buffer the response so failures never leave a partial page. */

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
