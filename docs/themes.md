<h1 align="center">Themes</h1>

<br/>

Place theme `.css` files in `/indexer/themes/`, then choose a theme from the settings menu. Find themes in [IVFi-themes](https://github.com/sixem/ivfi-themes), or create your own.

To change the folder or default theme, set `style.themes`:

```php
<?php
return [
    'style' => [
        'themes' => [
            'path' => '/indexer/themes/',
            'default' => false
        ]
    ]
];
```

The path is relative to the media root and must also be publicly accessible. For `default`, use the theme's filename without `.css`, or `false` for the built-in appearance. A user's saved choice takes precedence.

## Theme colours

The built-in colours are CSS custom properties on `:root`, so a theme can change them without matching selectors. For example:

```css
:root {
    --color-accent: #f0a050;
    --color-background: #0b0c10;
    --color-background-table-selected: rgb(240 160 80 / 16%);
}
```

The main ones are:

| Property | Used for |
| :- | :- |
| `--color-text`, `--color-text-secondary`, `--color-text-muted` | Body text, secondary text and hints |
| `--color-accent`, `--color-accent-light` | Media links, highlights and controls |
| `--color-background` | Page, table, gallery and panel backgrounds |
| `--color-background-popup` | Dialogs, tooltips and the context menu |
| `--color-surface-background`, `--color-surface-border` | Raised surfaces and their borders |
| `--color-divider` | Dividers and card borders |
| `--color-error`, `--color-success`, `--color-highlight` | Status colours |

Properties that refer to another one follow it: links and the gallery's selection border use `--color-accent`, for instance. Tints derived from a colour, such as `--color-background-table-selected`, are separate properties and need their own override. The gallery's colours are prefixed `--gallery-color-`, for example `--gallery-color-border`. The complete list is in [`src/css/variables.scss`](https://github.com/sixem/ivfi-php/blob/main/src/css/variables.scss).
