const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

module.exports = {
  entry: './src/main.js',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.[contenthash].js',
    clean: true,
  },
  module: {
    rules: [
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: ['@babel/preset-env'],
          },
        },
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: './index.html',
      title: '棋牌大厅',
    }),
  ],
  devServer: {
    port: 3000,
    hot: true,
    open: true,
    static: {
      directory: path.join(__dirname, 'src/assets'),
      publicPath: '/assets',
    },
  },
  resolve: {
    extensions: ['.js'],
  },
};
