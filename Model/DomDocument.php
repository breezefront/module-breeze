<?php

namespace Swissup\Breeze\Model;

class DomDocument
{
    public function loadHTML($html): \DOMDocument
    {
        $html = $this->escapeHtmlEntities($html);

        // BOM makes libxml read html as UTF-8. Do not use htmlentities() for this:
        // entities are not decoded inside <script>, <style>, and comments.
        // Invalid bytes are replaced, because older libxml versions switch
        // the rest of the page to latin1 when they see one.
        $html = "\u{FEFF}" . mb_scrub(preg_replace('/^(?:\xEF\xBB\xBF)+/', '', $html), 'UTF-8');

        libxml_use_internal_errors(true);
        $document = new \DOMDocument();
        $document->loadHTML($html, LIBXML_HTML_NODEFDTD | LIBXML_SCHEMA_CREATE);

        return $document;
    }

    public function saveHTML($document): string
    {
        $html = $document->saveHTML($document->documentElement);
        $html = '<!DOCTYPE html>' . $html;
        $html = $this->unescapeHtmlEntities($html);

        return $html;
    }

    public function getNodeAttribute($node, $code): string
    {
        return $this->unescapeHtmlEntities((string) $node->getAttribute($code));
    }

    public function escapeHtmlEntities($html): string
    {
        return strtr($html, $this->getHtmlEntities());
    }

    public function unescapeHtmlEntities($html): string
    {
        return strtr($html, array_flip($this->getHtmlEntities()));
    }

    public function getHtmlEntities(): array
    {
        return [
            '—' => 'bz-mdash',
            '“' => 'bz-ldquo',
            '”' => 'bz-rdquo',
            '@' => 'bz-at',
        ];
    }
}
