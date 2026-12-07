<?php
/**
 * Feeds for machines:
 *  - RSS of live jobs at /feed/zest-jobs/ (newest 30). Each item links to the card on its city hub.
 *  - IndexNow: when a job goes live, changes or comes down, Bing and the other IndexNow engines are told
 *    the hub, service and Recent Work pages that show it changed. The key file is served by the plugin.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Feeds {

	const FEED      = 'zest-jobs';
	const KEY_OPT   = 'zjm_indexnow_key';
	const REWRITE_V = 'zjm_rewrite_v';

	public static function init() {
		add_action( 'init', array( __CLASS__, 'register' ) );
		add_action( 'parse_request', array( __CLASS__, 'serve_key' ), 1 );
		add_action( 'transition_post_status', array( __CLASS__, 'on_status' ), 20, 3 );
	}

	public static function register() {
		add_feed( self::FEED, array( __CLASS__, 'rss' ) );
		if ( get_option( self::REWRITE_V ) !== ZJM_VERSION ) { // new feed route on an existing install
			flush_rewrite_rules( false );
			update_option( self::REWRITE_V, ZJM_VERSION );
		}
	}

	/* ---------- RSS ---------- */

	public static function rss() {
		$q = new WP_Query(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => 'publish',
				'posts_per_page' => 30,
				'orderby'        => 'date',
				'order'          => 'DESC',
			)
		);
		header( 'Content-Type: application/rss+xml; charset=' . get_option( 'blog_charset' ), true );
		echo '<?xml version="1.0" encoding="' . esc_attr( get_option( 'blog_charset' ) ) . '"?>' . "\n";
		echo '<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel>';
		echo '<title>' . esc_html( get_bloginfo( 'name' ) . ' — recent jobs' ) . '</title>';
		echo '<link>' . esc_url( ZJM_Settings::abs_url( ZJM_Settings::get( 'recent_work_url' ) ) ) . '</link>';
		echo '<atom:link href="' . esc_url( get_feed_link( self::FEED ) ) . '" rel="self" type="application/rss+xml" />';
		echo '<description>' . esc_html( 'Finished lawn and pest jobs near you, with photos.' ) . '</description>';
		echo '<language>en-us</language>';
		foreach ( $q->posts as $post ) {
			$j    = ZJM_Display::job( $post );
			$link = ZJM_Settings::hub_url( $j['city'] ) . '#job-' . $j['id'];
			echo '<item>';
			echo '<title>' . esc_html( $j['title'] ) . '</title>';
			echo '<link>' . esc_url( $link ) . '</link>';
			echo '<guid isPermaLink="false">' . esc_html( 'zjm-job-' . $j['id'] ) . '</guid>';
			echo '<pubDate>' . esc_html( mysql2date( 'D, d M Y H:i:s +0000', get_post_time( 'Y-m-d H:i:s', true, $post ), false ) ) . '</pubDate>';
			echo '<category>' . esc_html( $j['service'] ) . '</category>';
			echo '<description>' . esc_html( $j['writeup'] . ' (' . $j['area'] . ', ' . $j['date_text'] . ')' ) . '</description>';
			if ( $j['photos'] ) {
				$src = wp_get_attachment_image_src( $j['photos'][0]['id'], 'large' );
				if ( $src ) {
					echo '<media:content url="' . esc_url( $src[0] ) . '" medium="image" width="' . (int) $src[1] . '" height="' . (int) $src[2] . '"><media:description>' . esc_html( $j['photos'][0]['alt'] ) . '</media:description></media:content>';
				}
			}
			echo '</item>';
		}
		echo '</channel></rss>';
	}

	/* ---------- IndexNow ---------- */

	public static function key() {
		$key = get_option( self::KEY_OPT );
		if ( ! $key ) {
			$key = bin2hex( random_bytes( 16 ) );
			update_option( self::KEY_OPT, $key, true );
		}
		return $key;
	}

	/** Answer /{key}.txt with the key, as IndexNow checks it. */
	public static function serve_key() {
		$key  = get_option( self::KEY_OPT );
		$path = isset( $_SERVER['REQUEST_URI'] ) ? wp_parse_url( wp_unslash( $_SERVER['REQUEST_URI'] ), PHP_URL_PATH ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		if ( $key && '/' . $key . '.txt' === $path ) {
			header( 'Content-Type: text/plain; charset=utf-8' );
			echo esc_html( $key );
			exit;
		}
	}

	public static function on_status( $new, $old, $post ) {
		if ( ZJM_Post_Types::TYPE !== $post->post_type || ( 'publish' !== $new && 'publish' !== $old ) || ! ZJM_Settings::get( 'indexnow' ) ) {
			return;
		}
		$j    = ZJM_Display::job( $post );
		$urls = array_filter(
			array_unique(
				array(
					ZJM_Settings::hub_url( $j['city'] ),
					ZJM_Settings::service_url( $j['service'] ),
					ZJM_Settings::abs_url( ZJM_Settings::get( 'recent_work_url' ) ),
				)
			)
		);
		self::ping( $urls );
	}

	/** Tell IndexNow these pages changed. Same-site URLs only; does not wait for the answer. */
	public static function ping( array $urls ) {
		$host = wp_parse_url( home_url(), PHP_URL_HOST );
		$urls = array_values(
			array_filter(
				$urls,
				function ( $u ) use ( $host ) {
					return $u && wp_parse_url( $u, PHP_URL_HOST ) === $host;
				}
			)
		);
		if ( ! $urls || 'production' !== wp_get_environment_type() ) {
			return; // never from staging or a laptop
		}
		$key = self::key();
		wp_remote_post(
			'https://api.indexnow.org/indexnow',
			array(
				'timeout'  => 5,
				'blocking' => false,
				'headers'  => array( 'Content-Type' => 'application/json; charset=utf-8' ),
				'body'     => wp_json_encode(
					array(
						'host'        => $host,
						'key'         => $key,
						'keyLocation' => home_url( '/' . $key . '.txt' ),
						'urlList'     => $urls,
					)
				),
			)
		);
	}
}
