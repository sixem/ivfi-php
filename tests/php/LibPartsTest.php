<?php
declare(strict_types=1);

use PHPUnit\Framework\TestCase;

/* The lib/ parts only declare classes and functions, so they load without a build. */
require_once dirname(__DIR__, 2) . '/src/php/lib/helpers.php';
require_once dirname(__DIR__, 2) . '/src/php/lib/configuration.php';
require_once dirname(__DIR__, 2) . '/src/php/lib/auth.php';

final class LibPartsTest extends TestCase
{
    public function testHelpersBuildEscapedElements(): void
    {
        self::assertSame('<a href="/a&quot;b">x &lt;y&gt;</a>', Helpers::createElement('a', ['href' => '/a"b'], 'x <y>'));
        self::assertSame('<meta charset="utf-8">', Helpers::createElement('meta', ['charset' => 'utf-8']));
        self::assertSame('/themes/dark/', Helpers::joinUrlPaths('/themes/', '/dark/'));
        self::assertSame('/a/c', Helpers::normalizeRequestPath('/a//b/../c'));
    }

    public function testMergeConfigDefaultsFillsNamedSettingsAndKeepsLists(): void
    {
        $merged = mergeConfigDefaults(
            ['format' => ['title' => 'Custom'], 'extensions' => ['image' => ['png']]],
            ['format' => ['title' => 'Index of %s', 'sizes' => [' B']], 'extensions' => ['image' => ['jpg', 'png'], 'video' => ['mp4']]]
        );
        self::assertSame(['title' => 'Custom', 'sizes' => [' B']], $merged['format']);
        self::assertSame(['image' => ['png'], 'video' => ['mp4']], $merged['extensions']);
    }

    public function testMergeConfigDefaultsRejectsScalarSections(): void
    {
        $this->expectException(RuntimeException::class);
        mergeConfigDefaults(['filter' => false], ['filter' => ['file' => false]]);
    }

    public function testDigestHeaderParsing(): void
    {
        $header = 'username="emy", nonce="n", uri="/", qop=auth, nc=00000001, cnonce="c", response="r"';
        self::assertSame('emy', http_digest_parse($header)['username'] ?? null);
        self::assertFalse(http_digest_parse('username="emy"'));
        self::assertFalse(http_digest_parse($header . ', username="again"'));
    }
}
