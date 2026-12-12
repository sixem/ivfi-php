<%
const defaultConfig = require('./config.php')
  .replace(/^<\?php\s+return\s+/, '').trim().replace(/;$/, '')
  .replace(/__IVFI_ASSET_PATH__/g, indexerPath);

/* Build-time placeholders in the PHP parts (kept literal so make-standalone can find the asset paths). */
const placeholders = {
  __IVFI_ASSET_PATH__: indexerPath,
  __IVFI_DEFAULT_FAVICON__: require('../assets/favicon.webp')
};

/* Inlines a PHP part from lib/ or steps/ without its opening tag. */
const part = (source) => source
  .replace(/^<\?php\s*/, '').trimEnd()
  .replace(/__IVFI_(ASSET_PATH|DEFAULT_FAVICON)__/g, (name) => placeholders[name]);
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

/* Whether this build is served by the local dev server (pnpm dev) */
define('IVFI_DEV_SERVER', <%= typeof devServer !== 'undefined' && devServer ? 'true' : 'false' %>);

$config = <%= defaultConfig %>;
/* Local dev server: enable existing PHP and browser diagnostics. */
if(IVFI_DEV_SERVER) $config['debug'] = true;

<%= part(require('./steps/errors.php')) %>

/* Any potential libraries and so on for extra features will appear here */
<%= buildInject.readmeSupport &&
  buildInject.readmeSupport.PARSEDOWN_LIBRARY ?
  buildInject.readmeSupport.PARSEDOWN_LIBRARY : null %>

/* Set any additional CSS */
$additionalCss = "<%= additonalCss ? additonalCss.join('') : null %>";

/* Embedded at build time so both PHP distributions remain self-contained. */
$defaults = <%= defaultConfig %>;

/* Declarations (src/php/lib) */
<%= part(require('./lib/helpers.php')) %>

<%= part(require('./lib/auth.php')) %>

<%= part(require('./lib/themes.php')) %>

<%= part(require('./lib/configuration.php')) %>

<%= part(require('./lib/indexer.php')) %>

<%= part(require('./lib/page.php')) %>

/* Request flow (src/php/steps) */
<%= part(require('./steps/request.php')) %>

<%= part(require('./steps/configure.php')) %>

<%= part(require('./steps/listing.php')) %>

<%= part(require('./steps/head.php')) %>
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
          <th scope="col">
            <button type="button" sortable="true" data-tooltip="Sort by filename">Filename</button>
            <span class="sortingIndicator" aria-hidden="true"></span>
          </th>

          <th scope="col">
            <button type="button" sortable="true" data-tooltip="Sort by modification date">Modified</button>
            <span class="sortingIndicator" aria-hidden="true"></span>
          </th>

          <th scope="col">
            <button type="button" sortable="true" data-tooltip="Sort by filesize">Size</button>
            <span class="sortingIndicator" aria-hidden="true"></span>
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
        <label class="filterRegex"><input id="directory-filter-regex" type="checkbox" autocomplete="off"> Regex</label>
      </div>
      <p class="filterHint" id="directory-filter-hint">Press <kbd class="filterShortcut">Ctrl</kbd> <kbd>F</kbd> again for browser search</p>
    </div>

    <!-- [https://github.com/sixem/ivfi-php/ — The image and video friendly indexer]  -->  

    <script id="<?=SCRIPT_ID;?>" type="application/json"><?=$jsConfig;?></script>

    <script type="text/javascript">function getScrollbarWidth(){const e=document.createElement("div");e.style.visibility="hidden",e.style.overflow="scroll",e.style.msOverflowStyle="scrollbar",document.body.appendChild(e);const t=document.createElement("div");e.appendChild(t);const l=e.offsetWidth-t.offsetWidth;return e.parentNode.removeChild(e),l};document.documentElement.style.setProperty('--scrollbar-width', getScrollbarWidth() + 'px');</script>
    <?=$getInjectable('footer');?>
  </body>
</html><?php ob_end_flush(); ?>
