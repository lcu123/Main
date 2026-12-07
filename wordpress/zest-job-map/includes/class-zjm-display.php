<?php
/**
 * What visitors see: job cards, the map and the count line, as shortcodes for Elementor pages.
 *
 *   [zest_job_feed city="rocklin" service="rodent-exclusion" limit="12" pages="yes" reviews="yes" heading="h3"]
 *   [zest_job_map city="roseville,rocklin" height="420" feed="yes" limit="12"]
 *   [zest_job_count city="rocklin" service="rodent-exclusion" year="2026"]
 *
 * Speed and crawl rules:
 *  - Cards are plain HTML from the server: text, photos and links are in the page with scripts off.
 *  - Card CSS is printed once, inline, with the first block (no extra file to fetch).
 *  - Photos have width and height (no layout shift), srcset, and lazy loading; extra photos sit in a closed
 *    <details>, so they load only when opened.
 *  - The map box has a fixed height. Leaflet loads only when the map scrolls into view.
 *  - Only public fields are printed. The blurred point is the only point that exists.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Display {

	const VER_OPTION = 'zjm_cache_ver';
	const PAGE_VAR   = 'jobs_page';

	private static $css_done    = false;
	private static $script_done = false;

	public static function init() {
		add_shortcode( 'zest_job_feed', array( __CLASS__, 'sc_feed' ) );
		add_shortcode( 'zest_job_map', array( __CLASS__, 'sc_map' ) );
		add_shortcode( 'zest_job_count', array( __CLASS__, 'sc_count' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'register_assets' ) );
		add_action( 'transition_post_status', array( __CLASS__, 'on_status' ), 10, 3 );
		add_action( 'rest_api_init', array( __CLASS__, 'rest_routes' ) );
	}

	/* ---------- Shortcodes ---------- */

	public static function sc_feed( $atts ) {
		$a = shortcode_atts(
			array(
				'city'    => '',
				'service' => '',
				'limit'   => 12,
				'pages'   => 'no',
				'reviews' => 'yes',
				'heading' => 'h3',
			),
			$atts,
			'zest_job_feed'
		);
		return self::feed( $a );
	}

	public static function sc_map( $atts ) {
		$a = shortcode_atts(
			array(
				'city'    => '',
				'service' => '',
				'limit'   => 12,
				'height'  => 420,
				'feed'    => 'yes',
				'pages'   => 'yes',
				'reviews' => 'yes',
				'heading' => 'h3',
			),
			$atts,
			'zest_job_map'
		);
		$filter = self::filter( $a );
		$pins   = self::pins( $filter );
		if ( count( $pins ) < (int) ZJM_Settings::get( 'min_jobs' ) ) {
			return '';
		}
		$feed_html = 'yes' === $a['feed'] ? self::feed( $a, true ) : '';
		$on_page   = 'yes' === $a['feed'] ? self::$last_ids : array();
		foreach ( $pins as &$p ) {
			$p['url'] = in_array( $p['id'], $on_page, true ) ? '#job-' . $p['id'] : ZJM_Settings::hub_url( $p['city'] );
		}
		unset( $p );

		$height = max( 240, min( 800, (int) $a['height'] ) );
		$label  = self::describe( $filter );
		$html   = self::css() . self::script();
		$html  .= '<div class="zjm-map" role="region" aria-label="' . esc_attr( sprintf( 'Map of %s', $label ) ) . '" style="height:' . $height . 'px"'
			. ' data-zjm-pins="' . esc_attr( wp_json_encode( array_values( $pins ) ) ) . '">'
			. '<p class="zjm-map-wait">' . esc_html( sprintf( 'Map of %1$d %2$s. Pins are shown near, never at, each home.', count( $pins ), $label ) ) . '</p></div>';
		return $html . $feed_html;
	}

	public static function sc_count( $atts ) {
		$a      = shortcode_atts( array( 'city' => '', 'service' => '', 'year' => gmdate( 'Y' ) ), $atts, 'zest_job_count' );
		$filter = self::filter( $a );
		$year   = preg_match( '/^\d{4}$/', (string) $a['year'] ) ? (string) $a['year'] : '';
		$n      = self::count( $filter, $year );
		if ( $n < (int) ZJM_Settings::get( 'min_jobs' ) ) {
			return '';
		}
		$what = $filter['service_names'] ? strtolower( implode( ' and ', $filter['service_names'] ) ) . ' jobs' : 'jobs';
		$text = sprintf( 'Zest finished %1$d %2$s%3$s%4$s.', $n, $what, $filter['city_names'] ? ' in ' . implode( ' and ', $filter['city_names'] ) : '', $year ? ' in ' . $year : '' );
		return '<span class="zjm-count">' . esc_html( $text ) . '</span>';
	}

	/* ---------- Feed ---------- */

	private static $last_ids = array();

	private static function feed( array $a, $inside_map = false ) {
		$filter = self::filter( $a );
		$limit  = max( 1, min( 48, (int) $a['limit'] ) );
		$paged  = 'yes' === $a['pages'];
		$page   = $paged && isset( $_GET[ self::PAGE_VAR ] ) ? max( 1, (int) $_GET[ self::PAGE_VAR ] ) : 1; // phpcs:ignore WordPress.Security.NonceVerification
		$q      = new WP_Query( self::query_args( $filter ) + array( 'posts_per_page' => $limit, 'paged' => $page ) );
		self::$last_ids = wp_list_pluck( $q->posts, 'ID' );

		if ( ! $inside_map && (int) $q->found_posts < (int) ZJM_Settings::get( 'min_jobs' ) ) {
			return '';
		}
		if ( ! $q->posts ) {
			return '';
		}
		$heading = in_array( $a['heading'], array( 'h2', 'h3', 'h4' ), true ) ? $a['heading'] : 'h3';
		$html    = self::css() . self::script();
		$html   .= '<section class="zjm-feed" aria-label="' . esc_attr( 'Recent ' . self::describe( $filter ) ) . '"><div class="zjm-cards">';
		$jobs    = array();
		foreach ( $q->posts as $post ) {
			$job    = self::job( $post );
			$jobs[] = $job;
			$html  .= self::card( $job, $heading, 'yes' === $a['reviews'] );
		}
		$html .= '</div>';
		if ( $paged && $q->max_num_pages > 1 ) {
			$html .= '<nav class="zjm-pages" aria-label="More jobs">';
			if ( $page > 1 ) {
				$html .= '<a rel="prev" href="' . esc_url( 2 === $page ? remove_query_arg( self::PAGE_VAR ) : add_query_arg( self::PAGE_VAR, $page - 1 ) ) . '">&larr; Newer jobs</a>';
			}
			$html .= '<span>Page ' . (int) $page . ' of ' . (int) $q->max_num_pages . '</span>';
			if ( $page < $q->max_num_pages ) {
				$html .= '<a rel="next" href="' . esc_url( add_query_arg( self::PAGE_VAR, $page + 1 ) ) . '">Older jobs &rarr;</a>';
			}
			$html .= '</nav>';
		}
		$html .= '</section>';
		return $html . self::schema( $jobs, self::describe( $filter ) );
	}

	/** One card with the card CSS, for the office's preview. */
	public static function preview( $id ) {
		$saved          = self::$css_done;
		self::$css_done = false;
		$html           = self::css() . '<div class="zjm-feed"><div class="zjm-cards" style="grid-template-columns:1fr">' . self::card( self::job( $id ), 'h3', true ) . '</div></div>';
		self::$css_done = $saved;
		return $html;
	}

	private static function card( array $j, $heading, $reviews ) {
		$hub     = ZJM_Settings::hub_url( $j['city'] );
		$svc_url = ZJM_Settings::service_url( $j['service'] );
		$sizes   = '(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw';

		$h  = '<article class="zjm-card" id="job-' . (int) $j['id'] . '">';
		if ( $j['photos'] ) {
			$h .= '<figure class="zjm-cover">' . wp_get_attachment_image( $j['photos'][0]['id'], 'medium_large', false, array( 'loading' => 'lazy', 'decoding' => 'async', 'sizes' => $sizes, 'alt' => $j['photos'][0]['alt'] ) ) . '</figure>';
		}
		$h .= '<div class="zjm-body">';
		$h .= '<p class="zjm-meta"><time datetime="' . esc_attr( $j['date'] ) . '">' . esc_html( $j['date_text'] ) . '</time> · ' . esc_html( $j['area'] ) . '</p>';
		$h .= '<' . $heading . ' class="zjm-title">' . esc_html( $j['title'] ) . '</' . $heading . '>';
		if ( $reviews && $j['review'] ) {
			$h .= '<p class="zjm-stars" aria-label="' . esc_attr( $j['review']['stars'] . ' out of 5 stars' ) . '">' . str_repeat( '★', $j['review']['stars'] ) . str_repeat( '☆', 5 - $j['review']['stars'] ) . '</p>';
		}
		$h .= '<p class="zjm-sum">' . esc_html( $j['writeup'] ) . '</p>';
		$h .= '<p class="zjm-tags">';
		$h .= $svc_url ? '<a class="zjm-tag" data-zjm-ev="service" href="' . esc_url( $svc_url ) . '">' . esc_html( $j['service'] ) . '</a>' : '<span class="zjm-tag">' . esc_html( $j['service'] ) . '</span>';
		$h .= $hub ? '<a class="zjm-tag" data-zjm-ev="hub" href="' . esc_url( $hub ) . '">' . esc_html( $j['city'] ) . '</a>' : '';
		$h .= '</p>';

		// Everything else opens in place: no page per job, nothing loads until opened.
		$h .= '<details class="zjm-more"><summary data-zjm-ev="open">' . esc_html( count( $j['photos'] ) > 1 ? sprintf( 'See all %d photos and job details', count( $j['photos'] ) ) : 'See job details' ) . '</summary>';
		if ( count( $j['photos'] ) > 1 ) {
			$h .= '<div class="zjm-gallery">';
			foreach ( array_slice( $j['photos'], 1 ) as $ph ) {
				$h .= '<figure>' . wp_get_attachment_image( $ph['id'], 'medium_large', false, array( 'loading' => 'lazy', 'decoding' => 'async', 'sizes' => $sizes, 'alt' => $ph['alt'] ) );
				$h .= $ph['alt'] ? '<figcaption>' . esc_html( $ph['alt'] ) . '</figcaption>' : '';
				$h .= '</figure>';
			}
			$h .= '</div>';
		}
		$facts = array(
			'Service'   => $j['service'],
			'Problem'   => implode( ', ', $j['pests'] ),
			'Area'      => $j['area'],
			'Date'      => $j['date_text'],
			'Home'      => $j['home_type'],
			'Where'     => $j['where'],
			'Tech'      => $j['tech'],
		);
		$h .= '<dl class="zjm-facts">';
		foreach ( $facts as $k => $v ) {
			if ( '' !== (string) $v ) {
				$h .= '<dt>' . esc_html( $k ) . '</dt><dd>' . esc_html( $v ) . '</dd>';
			}
		}
		$h .= '</dl>';
		if ( $reviews && $j['review'] && '' !== $j['review']['text'] ) {
			$h .= '<blockquote class="zjm-review"><p>' . esc_html( $j['review']['text'] ) . '</p><footer>— ' . esc_html( $j['review']['name'] ) . '</footer></blockquote>';
		}
		$quote = ZJM_Settings::abs_url( ZJM_Settings::get( 'quote_url' ) );
		if ( $quote ) {
			$h .= '<p><a class="zjm-quote" data-zjm-ev="quote" href="' . esc_url( $quote ) . '">Get a quote</a></p>';
		}
		$h .= '</details></div></article>';
		return $h;
	}

	/* ---------- Data ---------- */

	/** Public fields of one live job. Nothing private is read here. */
	public static function job( $post ) {
		$post = get_post( $post );
		$id   = $post->ID;
		$m    = function ( $k ) use ( $id ) {
			return get_post_meta( $id, $k, true );
		};
		$service = wp_get_object_terms( $id, 'zjm_service', array( 'fields' => 'names' ) );
		$pests   = wp_get_object_terms( $id, 'zjm_pest', array( 'fields' => 'names' ) );
		$city    = (string) $m( 'zjm_city_name' );
		$hood    = (string) $m( 'zjm_neighborhood' );
		$date    = (string) $m( 'zjm_visit_date' );
		$photos  = array();
		foreach ( (array) $m( 'zjm_photo_ids' ) as $pid ) {
			$pid = (int) $pid;
			if ( $pid && wp_attachment_is_image( $pid ) ) {
				$photos[] = array( 'id' => $pid, 'alt' => (string) get_post_meta( $pid, '_wp_attachment_image_alt', true ) );
			}
		}
		$review = null;
		if ( $m( 'zjm_show_review' ) && (int) $m( 'zjm_review_stars' ) > 0 ) {
			$review = array(
				'stars' => max( 1, min( 5, (int) $m( 'zjm_review_stars' ) ) ),
				'text'  => (string) $m( 'zjm_review_text' ),
				'name'  => (string) $m( 'zjm_review_name' ),
			);
		}
		$city_only = (bool) $m( 'zjm_city_only' );
		return array(
			'id'        => $id,
			'title'     => get_the_title( $post ),
			'writeup'   => (string) $m( 'zjm_writeup' ),
			'service'   => $service && ! is_wp_error( $service ) ? $service[0] : '',
			'pests'     => $pests && ! is_wp_error( $pests ) ? $pests : array(),
			'city'      => $city,
			'hood'      => $city_only ? '' : ( 0 === strcasecmp( $hood, $city ) ? '' : $hood ),
			'area'      => ( ! $city_only && $hood && 0 !== strcasecmp( $hood, $city ) ) ? $hood . ', ' . $city : $city,
			'lat'       => (float) $m( 'zjm_lat' ),
			'lng'       => (float) $m( 'zjm_lng' ),
			'date'      => $date,
			'date_text' => $date ? date_i18n( 'M j, Y', strtotime( $date ) ) : '',
			'modified'  => get_post_modified_time( 'c', true, $post ),
			'published' => get_post_time( 'c', true, $post ),
			'home_type' => (string) $m( 'zjm_home_type' ),
			'where'     => (string) $m( 'zjm_where' ),
			'tech'      => $m( 'zjm_show_tech' ) ? (string) $m( 'zjm_tech_first' ) : '',
			'photos'    => $photos,
			'review'    => $review,
		);
	}

	/** city="rocklin,roseville" service="rodent-exclusion" -> term slugs and their names. */
	private static function filter( array $a ) {
		$out = array( 'cities' => array(), 'services' => array(), 'city_names' => array(), 'service_names' => array() );
		foreach ( array( 'city' => 'zjm_city', 'service' => 'zjm_service' ) as $att => $tax ) {
			foreach ( array_filter( array_map( 'trim', explode( ',', (string) ( isset( $a[ $att ] ) ? $a[ $att ] : '' ) ) ) ) as $v ) {
				$slug = sanitize_title( $v );
				$term = get_term_by( 'slug', $slug, $tax );
				$key  = 'city' === $att ? 'cities' : 'services';
				$out[ $key ][]                                    = $slug;
				$out[ 'city' === $att ? 'city_names' : 'service_names' ][] = $term ? $term->name : ucwords( str_replace( '-', ' ', $slug ) );
			}
		}
		return $out;
	}

	private static function describe( array $f ) {
		$what = $f['service_names'] ? strtolower( implode( ' and ', $f['service_names'] ) ) . ' jobs' : 'jobs';
		return $what . ( $f['city_names'] ? ' in ' . implode( ' and ', $f['city_names'] ) : '' );
	}

	private static function query_args( array $f ) {
		$tax = array();
		if ( $f['cities'] ) {
			$tax[] = array( 'taxonomy' => 'zjm_city', 'field' => 'slug', 'terms' => $f['cities'] );
		}
		if ( $f['services'] ) {
			$tax[] = array( 'taxonomy' => 'zjm_service', 'field' => 'slug', 'terms' => $f['services'] );
		}
		$args = array(
			'post_type'   => ZJM_Post_Types::TYPE,
			'post_status' => 'publish',
			'meta_key'    => 'zjm_visit_date', // phpcs:ignore WordPress.DB.SlowDBQuery
			'orderby'     => array( 'meta_value' => 'DESC', 'ID' => 'DESC' ),
		);
		if ( $tax ) {
			$args['tax_query'] = array( 'relation' => 'AND' ) + $tax; // phpcs:ignore WordPress.DB.SlowDBQuery
		}
		return $args;
	}

	/** Map pins: blurred point, title, date, a small photo. Cached until a job changes. */
	private static function pins( array $f ) {
		$key  = 'zjm_pins_' . md5( wp_json_encode( $f ) . self::ver() );
		$pins = get_transient( $key );
		if ( is_array( $pins ) ) {
			return $pins;
		}
		$q    = new WP_Query( self::query_args( $f ) + array( 'posts_per_page' => 500, 'no_found_rows' => true ) );
		$pins = array();
		foreach ( $q->posts as $post ) {
			$j = self::job( $post );
			if ( ! $j['lat'] || ! $j['lng'] ) {
				continue;
			}
			$thumb  = $j['photos'] ? wp_get_attachment_image_url( $j['photos'][0]['id'], 'thumbnail' ) : '';
			$pins[] = array(
				'id'    => $j['id'],
				'lat'   => $j['lat'],
				'lng'   => $j['lng'],
				'title' => $j['title'],
				'date'  => $j['date_text'],
				'area'  => $j['area'],
				'city'  => $j['city'],
				'img'   => $thumb ? $thumb : '',
			);
		}
		set_transient( $key, $pins, DAY_IN_SECONDS );
		return $pins;
	}

	private static function count( array $f, $year ) {
		$key = 'zjm_count_' . md5( wp_json_encode( $f ) . $year . self::ver() );
		$n   = get_transient( $key );
		if ( false !== $n ) {
			return (int) $n;
		}
		$args = self::query_args( $f ) + array( 'posts_per_page' => 1, 'fields' => 'ids' );
		if ( $year ) {
			$args['meta_query'] = array( // phpcs:ignore WordPress.DB.SlowDBQuery
				array( 'key' => 'zjm_visit_date', 'value' => array( $year . '-01-01', $year . '-12-31' ), 'compare' => 'BETWEEN' ),
			);
		}
		$q = new WP_Query( $args );
		$n = (int) $q->found_posts;
		set_transient( $key, $n, DAY_IN_SECONDS );
		return $n;
	}

	/* ---------- Schema ---------- */

	private static function schema( array $jobs, $label ) {
		$biz   = ZJM_Settings::get( 'business_id' );
		$biz   = $biz ? $biz : home_url( '/#organization' );
		$items = array();
		foreach ( $jobs as $i => $j ) {
			$place = array(
				'@type'   => 'Place',
				'name'    => $j['area'],
				'address' => array( '@type' => 'PostalAddress', 'addressLocality' => $j['city'], 'addressRegion' => 'CA', 'addressCountry' => 'US' ),
			);
			if ( $j['lat'] && $j['lng'] ) {
				$place['geo'] = array( '@type' => 'GeoCoordinates', 'latitude' => $j['lat'], 'longitude' => $j['lng'] );
			}
			$images = array();
			foreach ( $j['photos'] as $ph ) {
				$url = wp_get_attachment_image_url( $ph['id'], 'large' );
				if ( $url ) {
					$images[] = array( '@type' => 'ImageObject', 'contentUrl' => $url, 'caption' => $ph['alt'], 'contentLocation' => array( '@type' => 'Place', 'name' => $j['area'] ) );
				}
			}
			$item = array(
				'@type'           => 'Article',
				'@id'             => get_permalink() ? get_permalink() . '#job-' . $j['id'] : home_url( '/#job-' . $j['id'] ),
				'headline'        => $j['title'],
				'description'     => $j['writeup'],
				'datePublished'   => $j['published'],
				'dateModified'    => $j['modified'],
				'author'          => array( '@id' => $biz ),
				'publisher'       => array( '@id' => $biz ),
				'contentLocation' => $place,
				'about'           => array(
					'@type'      => 'Service',
					'name'       => $j['service'],
					'provider'   => array( '@id' => $biz ),
					'areaServed' => $place,
				),
			);
			if ( $images ) {
				$item['image'] = $images;
			}
			if ( $j['review'] ) {
				$item['review'] = array(
					'@type'        => 'Review',
					'reviewRating' => array( '@type' => 'Rating', 'ratingValue' => $j['review']['stars'], 'bestRating' => 5 ),
					'reviewBody'   => $j['review']['text'],
					'author'       => array( '@type' => 'Person', 'name' => $j['review']['name'] ),
					'datePublished' => $j['date'],
				);
			}
			$items[] = array( '@type' => 'ListItem', 'position' => $i + 1, 'item' => $item );
		}
		$data = array(
			'@context'        => 'https://schema.org',
			'@type'           => 'ItemList',
			'name'            => 'Recent ' . $label,
			'itemListElement' => $items,
		);
		return '<script type="application/ld+json">' . wp_json_encode( $data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG ) . '</script>';
	}

	/* ---------- Assets ---------- */

	public static function register_assets() {
		wp_register_script( 'zjm', plugins_url( 'assets/zjm.js', ZJM_FILE ), array(), ZJM_VERSION, array( 'in_footer' => true, 'strategy' => 'defer' ) );
		wp_localize_script(
			'zjm',
			'ZJM',
			array(
				'leaflet' => plugins_url( 'assets/vendor/leaflet/', ZJM_FILE ),
				'ver'     => ZJM_VERSION,
			)
		);
	}

	/** Small CSS, inline once per page, so cards never wait for a file. */
	private static function css() {
		if ( self::$css_done ) {
			return '';
		}
		self::$css_done = true;
		$accent = sanitize_hex_color( ZJM_Settings::get( 'accent' ) );
		$css    = file_get_contents( ZJM_DIR . 'assets/zjm.css' ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		return '<style id="zjm-css">:root{--zjm-accent:' . ( $accent ? $accent : '#412065' ) . '}' . $css . '</style>';
	}

	private static function script() {
		if ( ! self::$script_done ) {
			self::$script_done = true;
			if ( ! wp_script_is( 'zjm', 'registered' ) ) {
				self::register_assets();
			}
			wp_enqueue_script( 'zjm' );
		}
		return '';
	}

	/* ---------- Cache ---------- */

	public static function ver() {
		return (string) get_option( self::VER_OPTION, '1' );
	}

	/** A job went live, changed while live, or came down: bump the data cache and clear the page cache. */
	public static function on_status( $new, $old, $post ) {
		if ( ZJM_Post_Types::TYPE !== $post->post_type || ( 'publish' !== $new && 'publish' !== $old ) ) {
			return;
		}
		self::changed();
	}

	public static function changed() {
		update_option( self::VER_OPTION, (string) microtime( true ), true );
		do_action( 'breeze_clear_all_cache' ); // Breeze, incl. Cloudways Varnish; harmless when Breeze is off
	}

	/* ---------- Read-only JSON feed ---------- */

	public static function rest_routes() {
		register_rest_route(
			'zjm/v1',
			'/jobs',
			array(
				'methods'             => 'GET',
				'permission_callback' => '__return_true',
				'args'                => array(
					'city'    => array( 'type' => 'string' ),
					'service' => array( 'type' => 'string' ),
					'page'    => array( 'type' => 'integer', 'default' => 1, 'minimum' => 1 ),
				),
				'callback'            => array( __CLASS__, 'rest_jobs' ),
			)
		);
	}

	public static function rest_jobs( WP_REST_Request $r ) {
		$f    = self::filter( array( 'city' => (string) $r['city'], 'service' => (string) $r['service'] ) );
		$q    = new WP_Query( self::query_args( $f ) + array( 'posts_per_page' => 50, 'paged' => (int) $r['page'] ) );
		$jobs = array();
		foreach ( $q->posts as $post ) {
			$j = self::job( $post );
			$j['photos'] = array_map(
				function ( $ph ) {
					return array( 'url' => wp_get_attachment_image_url( $ph['id'], 'large' ), 'alt' => $ph['alt'] );
				},
				$j['photos']
			);
			$j['hub_url']     = ZJM_Settings::hub_url( $j['city'] );
			$j['service_url'] = ZJM_Settings::service_url( $j['service'] );
			unset( $j['id'] );
			$jobs[] = $j;
		}
		$resp = rest_ensure_response( array( 'total' => (int) $q->found_posts, 'pages' => (int) $q->max_num_pages, 'jobs' => $jobs ) );
		$resp->header( 'Cache-Control', 'public, max-age=900' );
		return $resp;
	}
}
