<?php
// The generated page loads this config in a separate process.
$processors = [
    'alternateLinks' => function ($data) use ($settings) {
        $photo = $data['files'][0];
        $data['files'] = array_map(fn($url) => array_replace($photo, ['url' => $url]), $settings['urls']);
        return $data;
    },
    'showInputUrls' => function ($data) {
        // Use the original URL as the label so the test can check both the input and the final link.
        foreach ($data['files'] as &$file) {
            $file[1] = $file['url'];
            if ($file['url'] === '/cover photo.jpg') {
                $file['url'] = '/custom/' . rawurlencode(substr($file['url'], 1));
            }
        }
        $data['directories'][0][1] = $data['directories'][0]['url'];
        return $data;
    },
    'appendSuffix' => function ($data) {
        foreach ($data['files'] as &$file) {
            $file['url'] .= $file[1] === 'photo#one.svg' ? '#page/' : '?v=7&album=/#cover';
            $file[1] = 'Cover';
        }
        return $data;
    },
];

return [
    'processor' => ['item' => $processors[$settings['processor']]],
    'encode_all' => $settings['encode_all'] ?? false,
];
