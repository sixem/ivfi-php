<?php
/* Configuration merging. */

/** Fill named settings recursively; explicit lists replace the defaults in full. */
function mergeConfigDefaults(array $config, array $defaults, $path = '')
{
  foreach($defaults as $key => $value)
  {
    if(!isset($config[$key]))
    {
      $config[$key] = $value;
    } else if(is_array($value))
    {
      $setting = $path . $key;
      if(!is_array($config[$key]))
      {
        /* These settings also support scalar shorthand in existing configs. */
        if(($setting === 'format.date' && is_string($config[$key]))
          || ($setting === 'footer' && is_bool($config[$key]))) continue;
        throw new RuntimeException('Configuration setting "' . $setting . '" must be an array.');
      }
      if($value && array_keys($value) !== range(0, count($value) - 1))
      {
        $config[$key] = mergeConfigDefaults($config[$key], $value, $setting . '.');
      }
    }
  }
  return $config;
}
