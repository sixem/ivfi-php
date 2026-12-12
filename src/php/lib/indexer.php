<?php
/* Directory listing: path checks, filtering, sizes, sorting and table rows. */

/**
 * Indexer Class
 *
 * Internally, helpers are always called as `Helpers::…`. The class still extends
 * Helpers because processor callbacks receive this instance and may use the
 * inherited helpers through it (e.g. `$indexer->joinPaths()`).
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

  private $processor;

  private $encodeAll;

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

    $prefix = trim($options['path']['prepend'] ?? '', '/');
    $this->pathPrepend = $prefix === '' ? '' : '/' . $prefix;

    $this->encodeAll = $options['encode_all'];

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
    $this->path = rtrim(Helpers::joinPaths($this->relative, $requested), '/');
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
      if(Helpers::isAboveCurrent($this->path, $this->relative))
      {
        $this->requested = $requested;
      } else {
        /* Directory is below the base directory; anything but 'weak' is treated as strict */
        if($options['path_checking'] !== 'weak')
        {
          throw new Exception(
            "requested path (is_dir) is below the public working directory. (mode: {$options['path_checking']})", 1
          );
        } else {
          /**
           * Weak mode permits external symlink targets only through paths
           * lexically inside the base directory, without resolving the links.
           */
          if(Helpers::isAboveCurrent($this->path, $this->relative, false))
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

          if(Helpers::isAboveCurrent($this->path, $this->relative))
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

    /* Options arrive merged with the configuration defaults, so no fallbacks are needed here. */
    $this->types = [];

    foreach($options['extensions'] as $type => $extensions)
    {
      foreach($extensions as $extension)
      {
        $this->types[strtolower($extension)] = $type;
      }
    }

    $this->filter = $options['filter'];
    $this->exclude = is_array($options['exclude']) ? $options['exclude'] : false;
    $this->format = [
      'sizes' => $options['format']['sizes'],
      'date' => $options['format']['date']
    ];
  }

  private function processorFileUrl($url)
  {
    return $this->encodeAll ? str_replace(['?', '#'], ['%3F', '%23'], $url) : $url;
  }

  private function applyProcessor(&$data, $prefix, $encodedPrefix)
  {
    $data = $this->processor['item']($data, $this);
    $sourceDirectory = $this->path . '/';
    foreach(['files', 'directories'] as $group)
    {
      if(!is_array($data[$group] ?? null)) continue;
      foreach($data[$group] as &$item)
      {
        // Entries a processor added or reshaped keep whatever URL it gave them.
        if(!is_string($item[0] ?? null) || !is_string($item['url'] ?? null)) continue;
        // Use the scanned path: processors can rename, reorder or duplicate entries.
        $name = substr($item[0], strrpos($item[0], '/') + 1);
        if($item[0] !== $sourceDirectory . $name) continue;
        $original = $prefix . $name;
        if($group === 'files') $original = $this->processorFileUrl($original);

        // A filename can contain '?' or '#'. Only a suffix after the full name is URL syntax.
        $length = strlen($original);
        if(strncmp($item['url'], $original, $length) !== 0) continue;
        $suffix = substr($item['url'], $length);
        if($suffix === '' || $suffix[0] === '?' || $suffix[0] === '#')
        {
          $item['url'] = $encodedPrefix . rawurlencode($name) . $suffix;
        }
      }
      unset($item);
    }
  }

  /** Mount a local link under the public prefix, preserving the processor's file URL. */
  private function publicHref($href)
  {
    return $this->pathPrepend . '/' . ltrim($href, '/');
  }

  private function directoryHref($href)
  {
    $end = strcspn($href, '?#');
    $path = rtrim(substr($href, 0, $end), '/') . '/';
    return $this->publicHref($path . substr($href, $end));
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
        'href' => $this->publicHref($fileUrl)
      ];

      /** Mark supported media for previews, filtering, and the gallery. */
      if(in_array($fileType[0], ['image', 'video', 'audio'], true))
      {
        $anchorAttributes['class'] = 'preview';
        $anchorAttributes['data-media-type'] = $fileType[0];
      }

      /** Create file name column */
      $tdFileName = Helpers::createElementHtml('td', [
        'data-raw' => $fileName
      ], Helpers::createElement(
        'a', $anchorAttributes, $fileName
      ));

      /** Create modified column */
      $tdModified = Helpers::createElementHtml('td', [
        'data-raw' => $fileModified[0]
      ], Helpers::createElementHtml('span', [], $fileModified[1]));

      /** Create size column */
      $tdSize = Helpers::createElement('td', [
        'data-raw' => $fileSize[0] === -1 ? 0 : $fileSize[0]
      ], $fileSize[1]);

      /** Create container and add to rows */
      $rows[] = Helpers::createElementHtml('tr', [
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
      $url = $this->directoryHref($dir['url']);

      /** Directory size */
      $knownSize = $this->directorySizes['enabled'] && $dir['size'] !== null;
      $size = $knownSize ? $this->getReadableFileSize($dir['size']) : '–';

      if($this->directorySizes['enabled'])
      {
        $totalSize = $totalSize === null || $dir['size'] === null ? null : $totalSize + $dir['size'];
      }

      /** Create directory name column */
      $tdDirectoryName = Helpers::createElementHtml('td', [
        'data-raw' => $dir[1]
      ], Helpers::createElement(
        'a', [
          'href' => $url
        ], '[' . $dir[1] . ']'
      ));

      /** Create modified column */
      $tdModified = Helpers::createElementHtml('td', [
        'data-raw' => $dir['modified'][0]
      ], Helpers::createElementHtml('span', [], $dir['modified'][1]));

      /** Create size column */
      $tdSize = Helpers::createElement('td', $knownSize
        ? ['data-raw' => $dir['size']]
        : [], $size
      );

      /** Create container and add to rows */
      $rows[] = Helpers::createElementHtml('tr', [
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
    $directory = $this->getCurrentDirectory();

    /* Gets the files from the current path and filter them */
    $data = $this->handleFiles($this->getFiles(), ($directory === '/'));

    /** Parent variables */
    $parentDirectory = dirname($directory);
    /* On Windows, dirname() returns '\' for a top-level folder. */
    if(DIRECTORY_SEPARATOR === '\\') $parentDirectory = str_replace('\\', '/', $parentDirectory);
    $parentHref = $this->directoryHref(Helpers::encodeUrlPath($parentDirectory));

    if($this->pathPrepend)
    {
      $prependedCurrent = ltrim(
        rtrim(Helpers::joinUrlPaths($this->pathPrepend, $directory), '/'), '/'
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
    $HTML = Helpers::createElementHtml('tr', [
      'class' => 'parent'
    ], implode('', array_merge([
      Helpers::createElementHtml('td', [], Helpers::createElement('a', [
          'href' => $parentHref
        ], '[Parent Directory]'))
      ],
      array_fill(0, 2, Helpers::createElementHtml('td', [], Helpers::createElement(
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
    $prefix = Helpers::joinUrlPaths($this->requested, '/');
    $encodedPrefix = Helpers::encodeUrlPath($prefix);
    $processor = $this->processor['item'];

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
      $item['modified'] = $this->formatModified($modified, $timezone['offset']);
      $item['type'] = 'directory';
      $item['url'] = $processor ? $prefix . $dirName : $encodedPrefix . rawurlencode($dirName);
      $item['size'] = $this->directorySizes['enabled'] && $this->directorySizes['source'] === 'filesystem'
        ? $this->getDirectorySize($dirPath, (bool) $this->directorySizes['recursive'])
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
      $item['size'] = $this->formatSize($size);
      $item['modified'] = $this->formatModified($modified, $timezone['offset']);
      $item['url'] = $processor
        ? $this->processorFileUrl($prefix . $fileName)
        : $encodedPrefix . rawurlencode($fileName);
    }

    unset($item);

    /* Pass data to processor if it is set */
    if($processor)
    {
      $this->applyProcessor($data, $prefix, $encodedPrefix);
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
    $data['size']['readable'] = $data['size']['total'] === null ? '–' : $this->getReadableFileSize($data['size']['total']);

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
    $requested = $this->requested;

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
    $output = Helpers::createElement('a', [
      'href' => '/'
    ], '/');

    $path = $this->directoryHref(Helpers::encodeUrlPath($path));

    $items = explode('/', ltrim($path, '/'));
    /* The public prefix is configured text, not an encoded scanned name. */
    $prefixSegments = $this->pathPrepend === '' ? 0 : substr_count($this->pathPrepend, '/');

    foreach($items as $i => $p)
    {
      $i++; $text = (($i !== 1 ? '/' : '') . ($i > $prefixSegments ? rawurldecode($p) : $p));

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
      $formatted = '<span data-view="desktop">' . Helpers::escape($this->formatDate(
        $this->format['date'][0], $stamp, $modifier
      )) . '</span><span data-view="mobile">' . Helpers::escape($this->formatDate(
        $this->format['date'][1], $stamp, $modifier
      )) . '</span>';
    } else {
      /* Both branches return safe HTML for the date-column wrapper. */
      $formatted = Helpers::escape($this->formatDate(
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
      $data['dotFile'] = Helpers::readJson(
        Helpers::joinPaths($this->path, DOTFILE_NAME)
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

    return array($size, $this->getReadableFileSize($size));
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
      $file = Helpers::joinPaths($path, $name);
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
