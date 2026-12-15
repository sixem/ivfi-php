<?php
declare(strict_types=1);

use PHPUnit\Framework\TestCase;

final class OutputEncodingTest extends TestCase
{
    private string $root;
    private array $fixtures = [];

    protected function setUp(): void
    {
        $this->root = sys_get_temp_dir() . '/ivfi-encoding-' . bin2hex(random_bytes(8));
        mkdir($this->root, 0700);
    }

    protected function tearDown(): void
    {
        // Remove only the exact fixtures created by this test, children first.
        foreach (array_reverse($this->fixtures) as $path) {
            is_dir($path) ? rmdir($path) : unlink($path);
        }
        rmdir($this->root);
    }

    private function fixture(string $name, ?string $contents = null): void
    {
        $path = $this->root . '/' . $name;
        if ($contents === null) {
            mkdir($path);
        } else {
            file_put_contents($path, $contents);
        }
        $this->fixtures[] = $path;
    }

    private function render(string $uri = '/', string $prepend = '', array $config = []): DOMXPath
    {
        $build = dirname(__DIR__, 2) . '/build/' . (getenv('IVFI_PHP_VARIANT') ?: 'indexer.php');
        self::assertFileExists($build, 'Run pnpm build before the PHP regression tests.');
        $this->fixture('.' . basename($build, '.php') . '.config.php', '<?php return ' . var_export($config + ['debug' => false], true) . ';');
        $process = proc_open(
            [(getenv('IVFI_PHP_BINARY') ?: PHP_BINARY), '-d', 'display_errors=stderr', __DIR__ . '/render.php', $build],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes,
            $this->root
        );
        self::assertIsResource($process);
        fwrite($pipes[0], json_encode(['uri' => $uri, 'prepend' => '', 'serverPrepend' => $prepend], JSON_THROW_ON_ERROR));
        fclose($pipes[0]);
        $html = stream_get_contents($pipes[1]);
        $errors = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        self::assertSame(0, proc_close($process), $errors);
        self::assertSame('', $errors);

        $document = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        try {
            // DOMDocument's HTML4 parser warns about legitimate HTML5 attributes/tags.
            self::assertTrue($document->loadHTML('<?xml encoding="UTF-8">' . $html));
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($previous);
        }
        $xpath = new DOMXPath($document);
        self::assertSame(1, $xpath->query('//div[@class="tableContainer"]/table')->length);
        self::assertSame(0, $xpath->query('//x-probe | //@onmouseover | //@onerror')->length);
        return $xpath;
    }

    public function testNormalRenderingAndProxyLinksArePreserved(): void
    {
        $this->fixture('photos');
        $this->fixture('photos/café & tea.jpg', 'image');
        $page = $this->render('/photos/', '/public');
        self::assertSame('Index of /photos/', $page->evaluate('string(//title)'));
        self::assertSame('café & tea.jpg', $page->evaluate('string(//tr[@class="file"]/td[1]/a)'));
        self::assertSame('/public/photos/café & tea.jpg', rawurldecode($page->evaluate('string(//tr[@class="file"]/td[1]/a/@href)')));
        self::assertSame(3, $page->query('//tr[@class="file"]/td')->length);
        self::assertSame(1, $page->query('//tr[@class="parent"]/td/a')->length);
    }

    public function testNestedListingAndThemeUrlsUseForwardSlashes(): void
    {
        foreach (['files', 'files/FDP', 'files/FDP/FDP250', 'files/FDP/FDP250/child',
            'themes', 'themes/Example'] as $directory) {
            $this->fixture($directory);
        }
        $this->fixture('files/FDP/FDP250/café & tea.jpg', 'image');
        $this->fixture('themes/Example/Example.css', 'body { color: white; }');
        $this->fixture('themes/Plain.css', 'body { color: black; }');
        $page = $this->render('/files/FDP/FDP250/', '/public/', [
            'style' => ['themes' => ['path' => '/themes/', 'default' => 'Example']],
        ]);
        self::assertSame('/public/files/FDP/FDP250/café & tea.jpg', rawurldecode($page->evaluate('string(//tr[@class="file"]/td[1]/a/@href)')));
        self::assertSame('/public/files/FDP/FDP250/child/', $page->evaluate('string(//tr[@class="directory"]/td[1]/a/@href)'));
        self::assertSame('/public/files/FDP/', $page->evaluate('string(//tr[@class="parent"]/td[1]/a/@href)'));
        $config = json_decode($page->evaluate('string(//script[@id="__IVFI_DATA__"])'), true, 512, JSON_THROW_ON_ERROR);
        self::assertSame('/themes/Example/Example.css', $config['style']['themes']['pool']['example']['path']);
        self::assertSame('/themes/Plain.css', $config['style']['themes']['pool']['plain']['path']);
        foreach ($page->query('//a/@href | //link/@href') as $link) {
            if (str_starts_with($link->nodeValue, '/')) {
                self::assertStringNotContainsString('\\', $link->nodeValue);
                self::assertStringNotContainsString('//', $link->nodeValue);
            }
        }
    }

    public function testThemeDirectoryNamesAreMatchedLiterally(): void
    {
        foreach (['themes', 'themes/C++', 'themes/Broken ('] as $directory) {
            $this->fixture($directory);
        }
        $this->fixture('themes/C++/C++.css', 'body { color: white; }');
        $this->fixture('themes/Broken (/index.css', 'body { color: black; }');
        $page = $this->render(config: ['style' => ['themes' => ['path' => '/themes/']]]);
        $config = json_decode($page->evaluate('string(//script[@id="__IVFI_DATA__"])'), true, 512, JSON_THROW_ON_ERROR);
        self::assertSame('/themes/C%2B%2B/C%2B%2B.css', $config['style']['themes']['pool']['c++']['path'] ?? null);
        self::assertSame('/themes/Broken%20%28/index.css', $config['style']['themes']['pool']['broken (']['path'] ?? null);
    }

    public function testFileAndDirectoryNamesStayTextAndAttributeValues(): void
    {
        $name = PHP_OS_FAMILY === 'Windows' ? "café & ' quote" : 'café & " onmouseover="probe" \' <x-probe>';
        $this->fixture($name);
        $this->fixture($name . '.jpg', 'image');
        $page = $this->render();
        foreach (['directory' => $name, 'file' => $name . '.jpg'] as $type => $expected) {
            $row = '//tr[@class="' . $type . '"]';
            $label = $type === 'directory' ? '[' . $expected . ']' : $expected;
            self::assertSame($label, $page->evaluate('string(' . $row . '/td[1]/a)'));
            self::assertSame($expected, $page->evaluate('string(' . $row . '/td[1]/@data-raw)'));
            self::assertSame('/' . $expected . ($type === 'directory' ? '/' : ''), rawurldecode($page->evaluate('string(' . $row . '/td[1]/a/@href)')));
        }
    }

    public function testTitleBreadcrumbsAndPrependValuesStayEncoded(): void
    {
        $name = PHP_OS_FAMILY === 'Windows' ? "folder & ' quote" : 'folder & " \' <x-probe>';
        $prefix = 'proxy" onmouseover="probe"><x-probe>';
        $this->fixture($name);
        $this->fixture($name . '/photo.jpg', 'image');
        $page = $this->render('/' . rawurlencode($name) . '/', '/' . $prefix);
        self::assertSame('Index of /' . $name . '/', $page->evaluate('string(//title)'));
        self::assertSame($prefix, $page->evaluate('string(//div[@class="path"]/a[2])'));
        self::assertSame('/' . $name . '/', $page->evaluate('string(//div[@class="path"]/a[3])'));
        self::assertSame('/' . $prefix . '/' . rawurlencode($name), $page->evaluate('string(//div[@class="path"]/a[3]/@href)'));
        self::assertSame('/' . $prefix . '/' . $name . '/photo.jpg', rawurldecode($page->evaluate('string(//tr[@class="file"]/td[1]/a/@href)')));
    }

    public function testNavigationUsesEncodedPathsAndDisplaysOriginalNames(): void
    {
        $parent = PHP_OS_FAMILY === 'Windows' ? 'Árvíz # %20' : 'Árvíz #? %20';
        $child = '100% & +';
        $path = '/' . rawurlencode($parent) . '/' . rawurlencode($child) . '/';
        $this->fixture($parent);
        $this->fixture("$parent/$child");
        $this->fixture("$parent/$child/photo%20one.svg", 'percent');
        $this->fixture("$parent/$child/photo one.svg", 'space');
        $this->fixture("$parent/$child/dir#1");
        $page = $this->render($path . '?sort=name', '/public');
        self::assertSame("Index of /$parent/$child/", $page->evaluate('string(//title)'));
        self::assertSame('/public/' . rawurlencode($parent) . '/', $page->evaluate('string(//tr[@class="parent"]/td/a/@href)'));
        self::assertSame('/public' . rtrim($path, '/'), $page->evaluate('string(//div[@class="path"]/a[last()]/@href)'));
        self::assertSame('/public' . $path . 'dir%231/', $page->evaluate('string(//tr[@class="directory"]/td/a/@href)'));
        foreach (['photo one.svg' => 'photo%20one.svg', 'photo%20one.svg' => 'photo%2520one.svg'] as $name => $url) {
            $link = $page->query("//tr[@class='file']/td[1]/a[.='$name']")->item(0);
            self::assertNotNull($link, $name);
            self::assertSame('/public' . $path . $url, $link->getAttribute('href'));
            self::assertSame('image', $link->getAttribute('data-media-type'));
        }
    }

    public function testBreadcrumbsDecodeFolderNamesButNotThePrefix(): void
    {
        $this->fixture('a%20b c');
        $page = $this->render('/' . rawurlencode('a%20b c') . '/', '/files%20v2');
        self::assertSame('files%20v2', $page->evaluate('string(//div[@class="path"]/a[2])'));
        self::assertSame('/a%20b c/', $page->evaluate('string(//div[@class="path"]/a[3])'));
    }

    public function testZeroFileNameUnderProxyPrefix(): void
    {
        $this->fixture('0', 'zero');
        $page = $this->render('/', '/public');
        self::assertSame('/public/0', $page->evaluate('string(//tr[@class="file"]/td[1]/a/@href)'));
    }

    public function testDiscoveredThemeNamesAreLiteralPathSegments(): void
    {
        $this->fixture('themes');
        $this->fixture('themes/Sky.[1] #');
        $this->fixture('themes/Sky.[1] #/Sky.[1] #.css', 'body {}');
        $this->fixture('themes/white%20light.css', 'body {}');
        $page = $this->render(config: ['style' => ['themes' => ['path' => '/themes/']]]);
        $config = json_decode($page->evaluate('string(//script[@id="__IVFI_DATA__"])'), true, 512, JSON_THROW_ON_ERROR);
        $pool = $config['style']['themes']['pool'];
        self::assertSame('/themes/Sky.%5B1%5D%20%23/Sky.%5B1%5D%20%23.css', $pool['sky.[1] #']['path']);
        self::assertSame('/themes/white%2520light.css', $pool['white%20light']['path']);
    }

    public function testMetadataAndEmbeddedJsonPreserveValuesWithoutCreatingMarkup(): void
    {
        $value = '</script><x-probe> & " \' <!-- <script>';
        $page = $this->render(config: [
            'format' => ['title' => $value . ' %s'],
            'metadata' => [['name' => 'description', 'content' => $value]],
        ]);
        self::assertSame($value . ' /', $page->evaluate('string(//title)'));
        self::assertSame($value, $page->evaluate('string(//meta[@name="description"]/@content)'));
        $json = $page->evaluate('string(//script[@id="__IVFI_DATA__"])');
        self::assertStringNotContainsString('<', $json);
        $config = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
        self::assertSame($value . ' %s', $config['format']['title']);
    }
}
