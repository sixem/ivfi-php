<?php
/* Static helpers for HTML output, paths and JSON. */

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

  /** Encode filesystem names as URL path segments, keeping directory separators. */
  public static function encodeUrlPath($path)
  {
    return str_replace('%2F', '/', rawurlencode($path));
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
  public static function readJson($filePath)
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
