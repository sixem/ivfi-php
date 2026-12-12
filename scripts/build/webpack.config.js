/** Build helpers */
import build from './build.helpers.js';
import WatchTypeScriptPlugin from './watch-typescript.js';

/** Package information */
const pck = build.readJson('./package.json');

/** Webpack plugins */
import HtmlWebpackPlugin from 'html-webpack-plugin';
import TerserPlugin from 'terser-webpack-plugin';
import MiniCssExtractPlugin from 'mini-css-extract-plugin';
import CssMinimizerPlugin from 'css-minimizer-webpack-plugin';

/** Developer imports */
import webpack from 'webpack';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

/** Resolve source and output paths from the repository root. */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Read build.options.js if it exists
 */
let buildOptions = build.readJson('./build.options.json');

/**
 * Set asset output directory (containing .js and .css files etc.)
 * 
 * (!) Can be set in `build.options.json`
 */
let assetDir = buildOptions && buildOptions.assetDir ? buildOptions.assetDir : 'indexer';

/** Trim any leading and trailing slash as well as double slashes */
assetDir = assetDir.replace(/([^:]\/)\/+/g, '$1').replace(/^\/|\/$/g, '');

if(assetDir.includes('\\') || assetDir.includes(':') ||
	assetDir.split('/').some((part) => !part || part === '.' || part === '..'))
{
	build.exit('assetDir must be a relative directory inside build/.');
}

/**
 * Parameters passed with `HtmlWebpackPlugin`
 */
let templateParameters = {
	buildInject: {},
	additonalCss: [],
	version: pck.version,
	indexerPath : `/${assetDir}/`
};

/**
 * Handle any extra build features
 */
if(buildOptions.extraFeatures)
{
	Object.keys(buildOptions.extraFeatures).forEach((key) =>
	{
		/** Is this feature enabled? */
		if(buildOptions.extraFeatures[key] === true)
		{
			/** Construct path, read the feature's JSON data */
			let path = `${buildOptions.extrasDir}/${key}`, data = build.readJson(`${path}/data.json`);

			if(data && data.integral && Object.keys(data.integral).length > 0)
			{
				let integrals = data.integral;

				/** Iterate over the feature's parts/snippets, read it and so on */
				Object.keys(integrals).forEach((part) =>
				{
					let relativePath = build.trimPartPath(integrals[part].path);
					let extractor = integrals[part].extractor;
					let partType = integrals[part].type || 'buildInject';

					let fullPath = `${path}/${relativePath}`;

					let options = typeof integrals[part].options === 'object' &&
						integrals[part].options !== null ? integrals[part].options : {};

					if(Object.hasOwn(build.extractors, extractor))
					{
						let integral = build.extractors[extractor](fullPath, options);

						/** If reading was successful - set injection values */
						if(integral)
						{
							if(partType === 'additonalCss')
							{
								templateParameters[partType].push(integral);
							} else {
								if(!Object.hasOwn(templateParameters[partType], key))
								{
									templateParameters[partType][key] = {};
								}
		
								templateParameters[partType][key][part] = integral;
							}
						}
					} else {
						build.exit('Extractor ', `'${extractor}'`, 'was not found.');
					}
				});
			}
		}
	});
}

/** Formats a date like "Friday, December 11th 2026" */
const formatBuildDate = (date) =>
{
	const day = date.getDate();
	const suffix = (day % 100 >= 11 && day % 100 <= 13)
		? 'th'
		: ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th');
	const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
	const month = date.toLocaleDateString('en-US', { month: 'long' });

	return `${weekday}, ${month} ${day}${suffix} ${date.getFullYear()}`;
};

const banner = () =>
{
	const now = new Date();

	return `
	@preserved


	## IVFi-PHP - ${pck.description} ##


	[Version: ${pck.version}]

	[Git: https://github.com/sixem/ivfi-php]

	[Build: [fullhash] @ ${formatBuildDate(now)}]

	[Chunkhash: [chunkhash]]


	Copyright (c) ${now.getFullYear()} emy | five.sh | github.com/sixem

	Licensed under GPL-3.0
	\n`;
};

const config = (env, argv) => {
	const isProduction = argv.mode === 'production';

	if(!env?.devServer)
	{
		if(buildOptions)
		{
			console.info('Build options:', JSON.stringify(buildOptions, null, 2), '\n');
		} else {
			console.info('No build options was found - skipping any potential build options during the build.\n');
		}
	}

	return {
		context: projectRoot,
		mode: isProduction ? 'production' : 'development',
		devtool: isProduction ? false : 'source-map',
		target: 'browserslist',
		entry: {
			index: './src/core/main.ts'
		},
		resolve: {
			extensions: ['.js', '.ts', '.json']
		},
		output: {
			filename: `${assetDir}/main.js`,
			path: projectRoot + '/build',
			publicPath: '/',
			clean: isProduction
		},
		optimization: {
			minimize: isProduction ? true : false,
			minimizer: [
				new TerserPlugin({
					extractComments: false
				}),
				new CssMinimizerPlugin()
			]
		},
		plugins: [
			...(!isProduction ? [new WatchTypeScriptPlugin()] : []),
			new HtmlWebpackPlugin({
				inject: false,
				minify: false,
				template: projectRoot + '/src/php/template.php',
				filename: 'indexer.php',
				templateParameters: () => {
					return { ...templateParameters, devServer: !isProduction && env?.devServer === true };
				}
			}),
			new MiniCssExtractPlugin({
				filename: `${assetDir}/css/style.css`
			}),
			new webpack.BannerPlugin({
				banner: isProduction ? banner() : 'IVFi-PHP development build | GPL-3.0',
				entryOnly: true
			}),
		],
		module: {
			rules: [
				{
					/* PHP sources inlined into template.php as text */
					test: /(config\.php|src[\\/]php[\\/](lib|steps)[\\/][^\\/]+\.php)$/,
					type: 'asset/source'
				},
				{
					test: /favicon\.webp$/,
					type: 'asset/inline'
				},
				{
					test: /\.tsx?$/,
					loader: 'ts-loader'
				},
				{
					test: /\.s[ac]ss$/i,
					use: [
						MiniCssExtractPlugin.loader,
						{
							loader: 'css-loader',
							options: {
								sourceMap: isProduction ? false : true
							}
						},
						{
							loader: 'postcss-loader',
							options: { postcssOptions: { config: false, plugins: ['autoprefixer'] } }
						},
						{
							loader: 'sass-loader'
						}
					],
				},
				{
					test: /\.(woff2)(\?v=[0-9]\.[0-9]\.[0-9])?$/,
					type: 'asset/resource',
					generator: {
						filename: `${assetDir}/assets/fonts/[name][ext]`
					}
				}
			]
		}
	};
};

export default config;
