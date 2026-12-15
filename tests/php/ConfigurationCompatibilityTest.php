<?php
declare(strict_types=1);

use PHPUnit\Framework\TestCase;

final class ConfigurationCompatibilityTest extends TestCase
{
    private string $root;
    private const AUTH_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    protected function setUp(): void
    {
        $this->root = sys_get_temp_dir() . '/ivfi-config-' . bin2hex(random_bytes(8));
        mkdir($this->root . '/media', 0700, true);
        mkdir($this->root . '/script', 0700);
        file_put_contents($this->root . '/media/photo.webp', 'fixture');
    }

    protected function tearDown(): void
    {
        $files = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($this->root, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($files as $file) {
            $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
        }
        rmdir($this->root);
    }

    public function testProcessorDirectorySizes(): void
    {
        mkdir($this->root . '/media/empty');
        mkdir($this->root . '/media/unknown');
        file_put_contents($this->root . '/media/empty/file', 'nonempty');
        foreach ($this->variants() as $variant) {
            $config = '<?php return ["directory_sizes"=>["enabled"=>true,"source"=>"processor"],'
                . '"processor"=>["item"=>function($data){foreach($data["directories"] as &$dir)'
                . '{if($dir[1]==="empty")$dir["size"]=0;}return $data;}]];';
            $response = $this->render($variant, $config);
            self::assertSame(200, $response['status']);
            self::assertStringContainsString('data-raw="0">0 B</td>', $response['body']);
            self::assertStringContainsString('data-count="size">–</span>', $response['body']);
        }
    }

    public function testDirectoryScanCountsVisibleFilesOnly(): void
    {
        mkdir($this->root . '/media/folder/nested', 0700, true);
        file_put_contents($this->root . '/media/folder/file', 'abc');
        file_put_contents($this->root . '/media/folder/.hidden', 'ignored');
        file_put_contents($this->root . '/media/folder/nested/file', '12345');
        foreach ($this->variants() as $variant) {
            foreach ([false, true] as $recursive) {
                $response = $this->render($variant, '<?php return ["directory_sizes"=>["enabled"=>true,"recursive"=>' . ($recursive ? 'true' : 'false') . ']];');
                self::assertSame(200, $response['status']);
                self::assertMatchesRegularExpression('/class="directory".*?<td data-raw="' . ($recursive ? 8 : 3) . '">/s', $response['body']);
            }
        }
    }

    public function testUnknownDirectorySizesSortLast(): void
    {
        foreach (['unknown', 'zero', 'large'] as $name) mkdir($this->root . '/media/' . $name);
        foreach ($this->variants() as $variant) {
            foreach (['SORT_ASC', 'SORT_DESC'] as $order) {
                $config = '<?php return ["directory_sizes"=>["enabled"=>true,"source"=>"processor"],'
                    . '"sorting"=>["enabled"=>true,"sort_by"=>"size","order"=>' . $order . '],'
                    . '"processor"=>["item"=>function($data){foreach($data["directories"] as &$dir)'
                    . '{$dir["size"]=["zero"=>0,"large"=>999][$dir[1]]??null;}return $data;}]];';
                $response = $this->render($variant, $config);
                self::assertSame(200, $response['status']);
                preg_match_all('/<tr class="directory"><td data-raw="([^"]+)"/', $response['body'], $matches);
                self::assertSame($order === 'SORT_ASC' ? ['zero', 'large', 'unknown'] : ['large', 'zero', 'unknown'], $matches[1]);
            }
        }
    }

    private function variants(): array
    {
        $variant = getenv('IVFI_PHP_VARIANT');
        return $variant ? [$variant] : ['indexer.php', 'standalone.php'];
    }

    private function render(string $variant, ?string $config = null, ?string $beside = null, array $request = []): array
    {
        $project = dirname(__DIR__, 2);
        copy($project . '/build/' . $variant, $this->root . '/script/custom.php');
        foreach (['media' => $config, 'script' => $beside] as $directory => $source) {
            $path = $this->root . '/' . $directory . '/.custom.config.php';
            if ($source !== null) file_put_contents($path, $source);
            elseif (is_file($path)) unlink($path);
        }
        $process = proc_open(
            [(getenv('IVFI_PHP_BINARY') ?: PHP_BINARY), $project . '/tests/php/render.php', $this->root . '/script/custom.php'],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes, $this->root . '/media'
        );
        self::assertIsResource($process);
        fwrite($pipes[0], json_encode($request + ['uri' => '/', 'prepend' => '', 'captureResponse' => true]));
        fclose($pipes[0]);
        $output = stream_get_contents($pipes[1]);
        $errors = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        self::assertSame(0, proc_close($process), $errors);
        $response = json_decode($output, true, 512, JSON_THROW_ON_ERROR);
        if ($response['status'] === 200) self::assertSame('', $errors);
        return $response + ['log' => $errors];
    }

    private function jsConfig(array $response): array
    {
        self::assertSame(200, $response['status']);
        self::assertSame(1, preg_match('~<script[^>]*id="__IVFI_DATA__"[^>]*>(.*?)</script>~s', $response['body'], $matches));
        return json_decode($matches[1], true, 512, JSON_THROW_ON_ERROR);
    }

    public function testPerformanceDefaultsTo250ItemsAndAllowsOverrides(): void
    {
        for ($i = 0; $i < 248; $i++) {
            file_put_contents($this->root . '/media/file-' . $i . '.txt', '');
        }
        foreach ($this->variants() as $variant) {
            self::assertFalse($this->jsConfig($this->render($variant))['performance']);
            self::assertTrue($this->jsConfig($this->render($variant, '<?php return ["performance" => true];'))['performance']);
        }
        mkdir($this->root . '/media/folder');
        foreach ($this->variants() as $variant) {
            self::assertTrue($this->jsConfig($this->render($variant))['performance']);
            self::assertFalse($this->jsConfig($this->render($variant, '<?php return ["performance" => false];'))['performance']);
            self::assertFalse($this->jsConfig($this->render($variant, '<?php return ["performance" => 251];'))['performance']);
        }
    }

    public function testDateAndFooterShorthandsWorkInBothDistributions(): void
    {
        foreach ($this->variants() as $variant) {
            foreach ([false, true] as $footer) {
                $response = $this->render($variant, '<?php return ' . var_export([
                    'format' => ['date' => 'Y-m-d'], 'footer' => $footer,
                ], true) . ';');
                self::assertSame(['Y-m-d', 'd/m/y'], $this->jsConfig($response)['format']['date']);
                self::assertSame($footer, strpos($response['body'], 'class="bottom"') !== false);
            }
        }
    }

    public function testObsoleteFooterSettingsAreIgnored(): void
    {
        foreach ($this->variants() as $variant) {
            foreach ([false, true] as $enabled) {
                foreach ([false, true, ['unused']] as $obsolete) {
                    $response = $this->render($variant, '<?php return ' . var_export([
                        'footer' => ['enabled' => $enabled, 'show_server_name' => $obsolete],
                        'credits' => false,
                    ], true) . ';');
                    self::assertSame(200, $response['status']);
                    self::assertSame($enabled, strpos($response['body'], 'class="bottom"') !== false);
                    self::assertSame($enabled, strpos($response['body'], 'Generated in') !== false);
                    self::assertStringNotContainsString('class="referenceGit"', $response['body']);
                }
            }
            $response = $this->render($variant, '<?php return ["footer" => ["show_server_name" => false]];');
            self::assertSame(200, $response['status']);
            self::assertStringContainsString('class="bottom"', $response['body']);
            self::assertStringContainsString('class="referenceGit"', $response['body']);
        }
    }

    public function testPartialNestedSettingsAndExplicitListsKeepTheirMeaning(): void
    {
        foreach ($this->variants() as $variant) {
            $response = $this->render($variant, '<?php return ' . var_export([
                'style' => ['themes' => ['default' => false], 'css' => []],
                'extensions' => ['image' => ['avif'], 'video' => []],
                'selection' => ['enabled' => false],
                'preview' => null,
            ], true) . ';');
            $config = $this->jsConfig($response);
            self::assertSame('/indexer/themes/', $config['style']['themes']['path']);
            self::assertSame(['image' => ['avif'], 'video' => [],
                'audio' => ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus']], $config['extensions']);
            self::assertFalse($config['selection']['enabled']);
            self::assertTrue($config['preview']['enabled']);
        }
    }

    public function testAudioIsMediaAndCanBeDisabledOrReclassified(): void
    {
        $extensions = ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus'];
        foreach (array_merge($extensions, ['ogv', 'txt']) as $extension) {
            file_put_contents($this->root . '/media/track.' . $extension, 'fixture');
        }
        foreach ($this->variants() as $variant) {
            $response = $this->render($variant);
            self::assertSame($extensions, $this->jsConfig($response)['extensions']['audio']);
            foreach (array_merge($extensions, ['ogv']) as $extension) {
                self::assertMatchesRegularExpression('~<a[^>]+href="[^"<]*track\.' . $extension . '"[^>]+class="preview"~', $response['body']);
            }
            self::assertDoesNotMatchRegularExpression('~<a[^>]+href="[^"<]*track\.txt"[^>]+class="preview"~', $response['body']);
            $disabled = $this->render($variant, '<?php return ["extensions" => ["audio" => [], "video" => ["ogg"]]];');
            self::assertSame([], $this->jsConfig($disabled)['extensions']['audio']);
            self::assertDoesNotMatchRegularExpression('~<a[^>]+href="[^"<]*track\.mp3"[^>]+class="preview"~', $disabled['body']);
            self::assertMatchesRegularExpression('~<a[^>]+href="[^"<]*track\.ogg"[^>]+class="preview"~', $disabled['body']);
        }
    }

    public function testArchiveSettingsDefaultAndValidateInBothDistributions(): void
    {
        foreach ($this->variants() as $variant) {
            $defaults = ['requestDelayMs' => 0, 'bufferLimitMib' => 256];
            self::assertSame($defaults, $this->jsConfig($this->render($variant))['selection']['archive']);
            $partial = '<?php return ["selection" => ["archive" => ["request_delay_ms" => 125]]];';
            self::assertSame(['requestDelayMs' => 125, 'bufferLimitMib' => 256],
                $this->jsConfig($this->render($variant, $partial))['selection']['archive']);
            $zero = '<?php return ["selection" => ["archive" => ["buffer_limit_mib" => 0]]];';
            self::assertSame(['requestDelayMs' => 0, 'bufferLimitMib' => 0],
                $this->jsConfig($this->render($variant, $zero))['selection']['archive']);
            $fraction = '<?php return ["selection" => ["archive" => ["buffer_limit_mib" => 0.5]]];';
            self::assertSame(['requestDelayMs' => 0, 'bufferLimitMib' => 0.5],
                $this->jsConfig($this->render($variant, $fraction))['selection']['archive']);
            foreach ([
                ['request_delay_ms' => -1], ['request_delay_ms' => 2147483648],
                ['request_delay_ms' => '10'], ['buffer_limit_mib' => -1],
                ['buffer_limit_mib' => 8589934592], ['buffer_limit_mib' => INF],
            ] as $invalid) {
                $config = '<?php return ' . var_export(['selection' => ['archive' => $invalid]], true) . ';';
                self::assertSame(500, $this->render($variant, $config)['status']);
            }
        }
    }

    public function testDefaultsAndConfigLookupRemainCompatibleAfterRenaming(): void
    {
        foreach ($this->variants() as $variant) {
            self::assertSame('d/m/y H:i', $this->jsConfig($this->render($variant))['format']['date'][0]);
            $config = $this->jsConfig($this->render($variant, '<?php return [];'));
            self::assertSame('m/d/y H:i', $config['format']['date'][0]);
            self::assertTrue($config['selection']['enabled']);
            $beside = '<?php return ["format" => ["title" => "Beside %s"]];';
            self::assertStringContainsString('<title>Beside /</title>', $this->render($variant, null, $beside)['body']);
            $working = '<?php return ["format" => ["title" => "Working %s"]];';
            self::assertStringContainsString('<title>Working /</title>', $this->render($variant, $working, $beside)['body']);
        }
    }

    public function testMalformedConfigFailsClosedWithoutExposingSource(): void
    {
        foreach ($this->variants() as $variant) {
            foreach (['<?php // no return', '<?php return "invalid";', '<?php return ["gallery" => "invalid"];', '<?php return ["authentication" => true];'] as $source) {
                $response = $this->render($variant, $source);
                self::assertSame(500, $response['status']);
                self::assertStringNotContainsString($this->root, $response['body']);
            }
        }
    }

    public function testCallbacksAndExtensionKeysSurviveMerging(): void
    {
        foreach ($this->variants() as $variant) {
            $response = $this->render($variant, <<<'CONFIG'
<?php return [
    'custom' => 'callback-value',
    'inject' => ['head' => function($data) {
        return '<meta name="callback-probe" content="' . $data['config']['custom'] . '">';
    }],
    'processor' => ['item' => function($data) {
        $data['files'][0][1] = 'processed.webp';
        return $data;
    }],
];
CONFIG
            );
            self::assertSame(200, $response['status']);
            self::assertStringContainsString('<meta name="callback-probe" content="callback-value">', $response['body']);
            self::assertStringContainsString('>processed.webp</a>', $response['body']);
        }
    }

    private function assertProcessorLinks(array $expected, array $settings, array $request = []): void
    {
        $fixture = var_export(__DIR__ . '/processors.php', true);
        $config = '<?php $settings = ' . var_export($settings, true) . "; return require $fixture;";
        foreach ($this->variants() as $variant) {
            $response = $this->render($variant, $config, request: $request);
            self::assertSame(200, $response['status']);
            $page = new DOMDocument();
            $page->loadHTML('<?xml encoding="UTF-8">' . $response['body'], LIBXML_NOERROR);
            $links = [];
            foreach ((new DOMXPath($page))->query('//tr[@class="file" or @class="directory"]/td[1]/a') as $link) {
                $links[$link->getAttribute('href')] = $link->textContent;
            }
            self::assertEquals($expected, $links, $variant);
        }
    }

    public function testProcessorFileUrlsArePreservedUnderThePublicPrefix(): void
    {
        $urls = [
            '/preview/?id=7', '/preview?id=7', '/preview/', '/preview',
            '/cover?album=/summer/', '/cover/#slide/', '/preview//?#',
            '/cover%3F%23/?album=/summer/&id=7#intro/',
        ];
        $settings = ['processor' => 'alternateLinks', 'urls' => $urls];
        foreach (['', '/public', '/0'] as $prefix) {
            $expected = [];
            foreach ($urls as $url) $expected[$prefix . $url] = 'photo.webp';
            $this->assertProcessorLinks($expected, $settings, ['serverPrepend' => $prefix]);
        }
    }

    public function testProcessorReceivesLegacyUrlsAndCanEncodeItsOwnLinks(): void
    {
        $names = ['cover photo.jpg', 'cover%20photo.jpg', 'cover#2.jpg'];
        if (PHP_OS_FAMILY !== 'Windows') $names[] = 'cover?.jpg';
        foreach ($names as $name) touch($this->root . '/media/' . $name);
        mkdir($this->root . '/media/album #');

        foreach ([false, true] as $encodeAll) {
            $expected = [
                '/photo.webp' => '/photo.webp',
                '/custom/cover%20photo.jpg' => '/cover photo.jpg',
                '/cover%2520photo.jpg' => '/cover%20photo.jpg',
                '/cover%232.jpg' => $encodeAll ? '/cover%232.jpg' : '/cover#2.jpg',
                '/album%20%23/' => '[/album #]',
            ];
            if (PHP_OS_FAMILY !== 'Windows') $expected['/cover%3F.jpg'] = $encodeAll ? '/cover%3F.jpg' : '/cover?.jpg';
            $this->assertProcessorLinks($expected, ['processor' => 'showInputUrls', 'encode_all' => $encodeAll]);
        }
    }

    public function testProcessorCanAppendAQueryOrFragmentToTheScannedFile(): void
    {
        $names = ['photo one.svg', 'photo%20one.svg', 'árvíz.svg'];
        if (PHP_OS_FAMILY !== 'Windows') $names[] = 'photo?one.svg';
        mkdir($this->root . '/media/album photos');
        touch($this->root . '/media/album photos/photo#one.svg');
        $expected = ['/album%20photos/photo%23one.svg#page/' => 'Cover'];
        foreach ($names as $name) {
            touch($this->root . '/media/album photos/' . $name);
            $expected['/album%20photos/' . rawurlencode($name) . '?v=7&album=/#cover'] = 'Cover';
        }
        foreach ([false, true] as $encodeAll) {
            $settings = ['processor' => 'appendSuffix', 'encode_all' => $encodeAll];
            $this->assertProcessorLinks($expected, $settings, ['uri' => '/album%20photos/']);
        }
    }

    public function testDotfileMetadataAndFiltersComposeWithConfiguredFilters(): void
    {
        file_put_contents($this->root . '/media/ignored.txt', 'ignored');
        file_put_contents($this->root . '/media/notes.md', 'notes');
        foreach ($this->variants() as $variant) {
            file_put_contents($this->root . '/media/.ivfi', '{"metadata":[]}');
            $response = $this->render($variant, '<?php return [];');
            self::assertSame(200, $response['status']);
            self::assertStringContainsString('>photo.webp</a>', $response['body']);
            file_put_contents($this->root . '/media/.ivfi', '{"ignore":["ignored*"],"exclude":["md"]}');
            $response = $this->render($variant, '<?php return ["filter" => ["file" => ["~\\.webp$~", "~^photo~"]]];');
            self::assertSame(200, $response['status']);
            self::assertStringContainsString('>photo.webp</a>', $response['body']);
            self::assertStringNotContainsString('>ignored.txt</a>', $response['body']);
            self::assertStringNotContainsString('>notes.md</a>', $response['body']);
        }
    }

    public function testEncodedPathsAndMalformedPreferencesRemainUsable(): void
    {
        $paths = ['/%2570rotected/' => '%70rotected', '/hash%23dir/' => 'hash#dir'];
        if (PHP_OS_FAMILY !== 'Windows') $paths['/question%3Fdir/'] = 'question?dir';
        foreach ($paths as $name) mkdir($this->root . '/media/' . $name);
        foreach ($this->variants() as $variant) {
            foreach ($paths as $uri => $name) {
                $response = $this->render($variant, null, null, ['uri' => $uri]);
                self::assertSame(200, $response['status']);
                self::assertStringContainsString('<title>Index of /' . $name . '/</title>', $response['body']);
            }
            foreach ([['invalid'], '{"style":{"theme":[]},"timezoneOffset":9223372036854775807}', 'not json'] as $cookie) {
                self::assertSame(200, $this->render($variant, null, null, ['cookies' => ['IVFi' => $cookie]])['status']);
            }
            self::assertSame(400, $this->render($variant, null, null, ['uri' => '/%00/'])['status']);
        }
    }

    public function testDigestIsBoundToTheRequestedResourceAndRejectsMalformedFields(): void
    {
        mkdir($this->root . '/media/protected');
        mkdir($this->root . '/media/public');
        $config = $this->authConfig(['restrict' => '~^/protected(?:/|$)~']);
        $digest = $this->digest($this->nonce(), '/protected/');
        foreach ($this->variants() as $variant) {
            foreach (['/protected/', '//protected/', '/public/../protected/'] as $uri) {
                self::assertSame(401, $this->render($variant, $config, null, ['uri' => $uri])['status']);
            }
            self::assertSame(200, $this->render($variant, $config, null, ['uri' => '/protected/', 'digest' => $digest])['status']);
            self::assertSame(400, $this->render($variant, $config, null, ['uri' => '/protected/?other=1', 'digest' => $digest])['status']);
            foreach ([$digest . ', username="fixture"', 'junk ' . $digest, str_replace('nc=00000001', 'nc=00000000', $digest)] as $invalid) {
                self::assertSame(401, $this->render($variant, $config, null, ['uri' => '/protected/', 'digest' => $invalid])['status']);
            }
            self::assertSame(200, $this->render($variant, $config, null, ['uri' => '/public/'])['status']);
        }
    }

    private function authConfig(array $options = []): string
    {
        return '<?php return ' . var_export(['authentication' => $options + [
            'users' => ['fixture' => 'secret'], 'secret' => self::AUTH_SECRET,
        ]], true) . ';';
    }

    private function nonce(?int $time = null, string $realm = 'Restricted content.', string $secret = self::AUTH_SECRET): string
    {
        $payload = ($time ?? time()) . ':' . bin2hex(random_bytes(16));
        return $payload . ':' . hash_hmac('sha256', "ivfi-digest\n" . $realm . "\n" . $payload, hex2bin($secret));
    }

    private function digest(string $nonce, string $uri = '/', string $password = 'secret', string $username = 'fixture'): string
    {
        $response = md5(md5($username . ':Restricted content.:' . $password) . ':' . $nonce . ':00000001:client:auth:' . md5('GET:' . $uri));
        return 'username="' . $username . '", nonce="' . $nonce . '", nc=00000001, cnonce="client", qop=auth, uri="' . $uri . '", response="' . $response . '"';
    }

    public function testDigestRejectsUnissuedExpiredAndAlteredNonces(): void
    {
        foreach ($this->variants() as $variant) {
            $config = $this->authConfig();
            $nonce = $this->nonce();
            $valid = $this->digest($nonce);
            // Reuse inside the lifetime remains valid; this scheme intentionally has no replay store.
            for ($i = 0; $i < 2; $i++) {
                $response = $this->render($variant, $config, null, ['digest' => $valid]);
                self::assertSame(200, $response['status']);
                self::assertStringNotContainsString(self::AUTH_SECRET, $response['body']);
            }
            $parts = explode(':', $nonce);
            foreach ([
                'fixture-nonce',
                $this->nonce(time() - 301),
                $this->nonce(time() + 60),
                $this->nonce(null, 'Other realm'),
                $this->nonce(null, 'Restricted content.', str_repeat('ab', 32)),
                ($parts[0] - 1) . ':' . $parts[1] . ':' . $parts[2],
                $parts[0] . ':' . str_repeat('0', 32) . ':' . $parts[2],
                $parts[0] . ':' . $parts[1] . ':' . str_repeat('0', 64),
            ] as $invalid) {
                self::assertSame(401, $this->render($variant, $config, null, ['digest' => $this->digest($invalid)])['status']);
            }
            self::assertSame(401, $this->render($variant, $config, null, ['digest' => $this->digest($nonce, '/', 'wrong')])['status']);
            self::assertSame(401, $this->render($variant, $config, null, ['method' => 'POST', 'digest' => $valid])['status']);
        }
    }

    public function testAuthenticationRequiresSecretAndPreservesShorthandUsers(): void
    {
        foreach ($this->variants() as $variant) {
            foreach ([null, '', 'short', str_repeat('g', 64), 42, ['invalid']] as $secret) {
                $response = $this->render($variant, $this->authConfig(['secret' => $secret]));
                self::assertSame(500, $response['status']);
                self::assertSame('<h3>500 Internal Server Error</h3>', $response['body']);
                self::assertStringContainsString('authentication.secret', $response['log']);
            }
            $shorthand = '<?php return ' . var_export(['authentication' => [
                'fixture' => 'secret', 'secret' => self::AUTH_SECRET,
            ]], true) . ';';
            self::assertSame(200, $this->render($variant, $shorthand, null, ['digest' => $this->digest($this->nonce())])['status']);
            self::assertSame(401, $this->render($variant, $shorthand, null, [
                'digest' => $this->digest($this->nonce(), '/', self::AUTH_SECRET, 'secret'),
            ])['status']);
        }
    }

    public function testOnlyServerPrependAffectsLinksAndDigestTargets(): void
    {
        foreach ($this->variants() as $variant) {
            $header = '/untrusted-marker" onmouseover="probe';
            $response = $this->render($variant, null, null, ['prepend' => $header]);
            self::assertSame(200, $response['status']);
            self::assertStringContainsString('href="/photo.webp"', $response['body']);
            self::assertStringNotContainsString('untrusted-marker', $response['body']);
            $response = $this->render($variant, null, null, ['prepend' => $header, 'serverPrepend' => '/trusted']);
            self::assertStringContainsString('href="/trusted/photo.webp"', $response['body']);
            self::assertStringNotContainsString('untrusted-marker', $response['body']);

            $config = $this->authConfig();
            $nonce = $this->nonce();
            $response = $this->render($variant, $config, null, [
                'digest' => $this->digest($nonce, '/trusted/'), 'serverPrepend' => '/trusted', 'prepend' => $header,
            ]);
            self::assertSame(200, $response['status']);
            self::assertSame(400, $this->render($variant, $config, null, [
                'digest' => $this->digest($nonce, '/trusted/'), 'prepend' => '/trusted',
            ])['status']);
            self::assertSame(200, $this->render($variant, $config, null, [
                'digest' => $this->digest($nonce), 'prepend' => $header,
            ])['status']);
        }
    }

}
