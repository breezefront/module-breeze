<?php

namespace Swissup\Breeze\Test\Unit\Model;

use PHPUnit\Framework\TestCase;
use Swissup\Breeze\Model\DomDocument;

class DomDocumentTest extends TestCase
{
    private const HTML = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Été — “日本”</title>'
        . '<style>.a::before { content: "›—“”"; }</style>'
        . '<script>var a = "› é 😀 &amp;" && 1 < 2;</script></head>'
        . '<body><!-- › é --><p @click="go()" title="é › &amp;">› é 😀 &lt;b&gt; &amp;</p></body></html>';

    public function testHtmlStaysTheSame(): void
    {
        $this->assertSame(self::HTML, $this->process(self::HTML));
    }

    public function testLeadingBomIsRemoved(): void
    {
        $this->assertSame(self::HTML, $this->process("\u{FEFF}" . self::HTML));
    }

    public function testInvalidByteDoesNotBreakTheRestOfThePage(): void
    {
        $html = str_replace('<body>', "<body><i>\xE9</i>", self::HTML);
        $expected = str_replace('<body>', '<body><i>?</i>', self::HTML);

        $this->assertSame($expected, $this->process($html));
    }

    private function process(string $html): string
    {
        $dom = new DomDocument();

        return $dom->saveHTML($dom->loadHTML($html));
    }
}
