<?php
/**
 * Google Business Profile posts.
 *
 * An approved job whose "Post this job to Google" box is ticked is posted, with its cover photo and a
 * "Learn more" button to its card, to whichever of the office's Google profiles is closest to it.
 * A few a day at most, in office hours, oldest first. Taking a job down or rejecting it deletes its Google post.
 *
 * Secrets live in wp-config.php, never in the database:
 *   ZJM_GOOGLE_CLIENT_ID, ZJM_GOOGLE_CLIENT_SECRET  (Google Cloud → APIs → Credentials → OAuth client, type "Web")
 *   ZJM_GOOGLE_REFRESH_TOKEN                        (shown once by "Connect Google" on the Settings page)
 * The access token is kept in memory for one request only.
 *
 * NOT YET RUN AGAINST GOOGLE: Google must first approve the Business Profile API for the project.
 * Built to Google's documentation: accounts (Account Management v1), locations (Business Information v1),
 * local posts (My Business v4).
 */

defined( 'ABSPATH' ) || exit;

class ZJM_GBP {

	const SCOPE     = 'https://www.googleapis.com/auth/business.manage';
	const AUTH_URL  = 'https://accounts.google.com/o/oauth2/v2/auth';
	const TOKEN_URL = 'https://oauth2.googleapis.com/token';
	const ACCOUNTS  = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
	const INFO      = 'https://mybusinessbusinessinformation.googleapis.com/v1/';
	const POSTS     = 'https://mybusiness.googleapis.com/v4/';
	const DAY_OPT   = 'zjm_gbp_day';   // array( 'date' => Y-m-d, 'count' => n )
	const LAST_OPT  = 'zjm_gbp_last';  // last run's line for the Settings page
	const OPEN_HOUR = 9;
	const SHUT_HOUR = 17;

	private static $token = '';

	public static function init() {
		add_action( ZJM_CRON_HOOK, array( __CLASS__, 'run' ), 20 ); // after the hourly pull
		add_action( 'transition_post_status', array( __CLASS__, 'on_status' ), 30, 3 );
		add_action( 'admin_post_zjm_gbp_connect', array( __CLASS__, 'handle_connect' ) );
		add_action( 'admin_post_zjm_gbp_back', array( __CLASS__, 'handle_back' ) );
		add_action( 'admin_post_zjm_gbp_load', array( __CLASS__, 'handle_load' ) );
	}

	/* ---------- State ---------- */

	public static function has_client() {
		return defined( 'ZJM_GOOGLE_CLIENT_ID' ) && ZJM_GOOGLE_CLIENT_ID && defined( 'ZJM_GOOGLE_CLIENT_SECRET' ) && ZJM_GOOGLE_CLIENT_SECRET;
	}

	public static function connected() {
		return self::has_client() && defined( 'ZJM_GOOGLE_REFRESH_TOKEN' ) && ZJM_GOOGLE_REFRESH_TOKEN;
	}

	/** Profiles ticked on the Settings page. */
	public static function locations( $only_on = true ) {
		$out = array();
		foreach ( (array) ZJM_Settings::get( 'gbp_locations' ) as $loc ) {
			if ( ! $only_on || ! empty( $loc['on'] ) ) {
				$out[] = $loc;
			}
		}
		return $out;
	}

	/** Why posting is not happening right now, or '' when it can. */
	public static function blocked() {
		if ( ! ZJM_Settings::get( 'gbp_on' ) ) {
			return 'Google posting is switched off in Settings.';
		}
		if ( ! self::connected() ) {
			return 'Google is not connected.';
		}
		if ( ! self::locations() ) {
			return 'No Google profile is ticked.';
		}
		if ( function_exists( 'wp_get_environment_type' ) && 'production' !== wp_get_environment_type() ) {
			return 'This is not the live site, so nothing is posted to Google.';
		}
		return '';
	}

	/** One line for the Settings page and the review screen. */
	public static function status_line() {
		$why  = self::blocked();
		$last = get_option( self::LAST_OPT );
		$out  = $why ? $why : 'On. Up to ' . (int) ZJM_Settings::get( 'gbp_per_day' ) . ' post(s) a day, ' . self::OPEN_HOUR . ' a.m. to ' . ( self::SHUT_HOUR - 12 ) . ' p.m.';
		if ( is_array( $last ) && ! empty( $last['at'] ) ) {
			$out .= ' Last run ' . $last['at'] . ': ' . $last['note'];
		}
		return $out;
	}

	/** What happened to one job's Google post, for the review screen. */
	public static function job_line( $id ) {
		$post_id = get_post_meta( $id, '_zjm_gbp_post_id', true );
		if ( $post_id ) {
			$when = get_post_meta( $id, '_zjm_gbp_posted_at', true );
			if ( get_post_meta( $id, '_zjm_gbp_removed', true ) ) {
				return 'Posted to Google on ' . $when . ', then deleted from Google when the job came down.';
			}
			if ( get_post_meta( $id, '_zjm_gbp_delete_failed', true ) ) {
				return 'Posted to Google on ' . $when . '. Deleting it failed; it will be tried again every hour.';
			}
			return 'Posted to Google on ' . $when . ' (' . get_post_meta( $id, '_zjm_gbp_location_title', true ) . ').';
		}
		$err = get_post_meta( $id, '_zjm_gbp_error', true );
		if ( $err ) {
			return 'Google refused this post: ' . $err;
		}
		return '';
	}

	/* ---------- The hourly run ---------- */

	public static function run() {
		if ( self::blocked() ) {
			return;
		}
		$note = '';
		try {
			$note = self::retry_deletes();
			$now  = current_time( 'timestamp' );
			$hour = (int) gmdate( 'G', $now );
			if ( $hour < self::OPEN_HOUR || $hour >= self::SHUT_HOUR ) {
				return;
			}
			$today = gmdate( 'Y-m-d', $now );
			$day   = get_option( self::DAY_OPT );
			$count = is_array( $day ) && isset( $day['date'] ) && $day['date'] === $today ? (int) $day['count'] : 0;
			$left  = (int) ZJM_Settings::get( 'gbp_per_day' ) - $count;
			if ( $left <= 0 ) {
				return;
			}
			$posted = 0;
			foreach ( self::queue( $left ) as $id ) {
				if ( self::post_job( $id ) ) {
					$posted++;
					update_option( self::DAY_OPT, array( 'date' => $today, 'count' => $count + $posted ), false );
				}
			}
			$note .= $posted ? $posted . ' job(s) posted.' : '';
		} catch ( Exception $e ) {
			$note .= ' Stopped: ' . $e->getMessage() . ' Trying again next hour.';
		}
		if ( '' !== trim( $note ) ) {
			update_option( self::LAST_OPT, array( 'at' => current_time( 'mysql' ), 'note' => trim( $note ) ), false );
		}
	}

	/** Live jobs that want a Google post and have never had one, oldest approval first. */
	public static function queue( $limit ) {
		return get_posts(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => 'publish',
				'posts_per_page' => (int) $limit,
				'fields'         => 'ids',
				'orderby'        => 'meta_value',
				'meta_key'       => '_zjm_approved_at',
				'order'          => 'ASC',
				'meta_query'     => array(
					'relation' => 'AND',
					array( 'key' => '_zjm_gbp_wanted', 'value' => '1' ),
					array( 'key' => '_zjm_gbp_post_id', 'compare' => 'NOT EXISTS' ),
					array( 'key' => '_zjm_gbp_error', 'compare' => 'NOT EXISTS' ),
				),
			)
		);
	}

	/**
	 * Post one job. True when Google took it. A refusal that names this job is saved on the job and it is not
	 * tried again; anything that is not about this job (sign-in, rate limit, Google down) throws and stops the run.
	 */
	public static function post_job( $id ) {
		$text = trim( (string) get_post_meta( $id, '_zjm_gbp_text', true ) );
		if ( '' === $text ) {
			$text = wp_trim_words( (string) get_post_meta( $id, 'zjm_writeup', true ), 45, '…' );
		}
		if ( get_post_meta( $id, '_zjm_sensitive', true ) || ZJM_Privacy::looks_like_address( $text ) ) {
			update_post_meta( $id, '_zjm_gbp_error', 'Not sent: sensitive job, or the text looks like it names a street.' );
			return false;
		}
		$loc = self::closest( (float) get_post_meta( $id, 'zjm_lat', true ), (float) get_post_meta( $id, 'zjm_lng', true ) );
		if ( ! $loc ) {
			throw new Exception( 'No Google profile is ticked.' );
		}
		$city = get_post_meta( $id, 'zjm_city_name', true );
		$body = array(
			'languageCode' => 'en-US',
			'summary'      => mb_substr( $text, 0, 1500 ),
			'topicType'    => 'STANDARD',
			'callToAction' => array(
				'actionType' => 'LEARN_MORE',
				'url'        => ZJM_Settings::hub_url( $city ) . '#job-' . $id,
			),
		);
		$photos = (array) get_post_meta( $id, 'zjm_photo_ids', true );
		$cover  = $photos ? wp_get_attachment_image_url( (int) $photos[0], 'large' ) : '';
		if ( $cover ) {
			$body['media'] = array( array( 'mediaFormat' => 'PHOTO', 'sourceUrl' => $cover ) );
		}
		$r = self::api( 'POST', self::POSTS . $loc['path'] . '/localPosts', $body );
		if ( $r['code'] >= 400 ) {
			update_post_meta( $id, '_zjm_gbp_error', $r['error'] );
			return false;
		}
		if ( empty( $r['json']['name'] ) ) {
			update_post_meta( $id, '_zjm_gbp_error', 'Google answered without a post ID. Look on the profile before ticking it again.' );
			return false;
		}
		update_post_meta( $id, '_zjm_gbp_post_id', sanitize_text_field( $r['json']['name'] ) );
		update_post_meta( $id, '_zjm_gbp_posted_at', current_time( 'mysql' ) );
		update_post_meta( $id, '_zjm_gbp_location_title', $loc['title'] );
		return true;
	}

	/** The ticked profile nearest the job's (blurred) pin. With one profile, that one. */
	public static function closest( $lat, $lng, $locs = null ) {
		$locs = null === $locs ? self::locations() : $locs;
		$best = null;
		$dist = INF;
		foreach ( $locs as $loc ) {
			if ( ! isset( $loc['lat'], $loc['lng'] ) || '' === $loc['lat'] ) {
				$d = INF - 1; // no pin on the profile: only chosen when nothing else has one
			} else {
				$d = ZJM_Privacy::miles( $lat, $lng, (float) $loc['lat'], (float) $loc['lng'] );
			}
			if ( null === $best || $d < $dist ) {
				$best = $loc;
				$dist = $d;
			}
		}
		return $best;
	}

	/* ---------- Taking posts down ---------- */

	public static function on_status( $new, $old, $post ) {
		if ( ZJM_Post_Types::TYPE !== $post->post_type || 'publish' !== $old || 'publish' === $new ) {
			return;
		}
		self::delete_for_job( $post->ID );
	}

	public static function delete_for_job( $id ) {
		$name = get_post_meta( $id, '_zjm_gbp_post_id', true );
		if ( ! $name || get_post_meta( $id, '_zjm_gbp_removed', true ) ) {
			return;
		}
		try {
			$r = self::api( 'DELETE', self::POSTS . $name );
			if ( $r['code'] < 400 || 404 === $r['code'] ) {
				update_post_meta( $id, '_zjm_gbp_removed', 1 );
				delete_post_meta( $id, '_zjm_gbp_delete_failed' );
				return;
			}
		} catch ( Exception $e ) {
			unset( $e ); // fall through: tried again next hour
		}
		update_post_meta( $id, '_zjm_gbp_delete_failed', 1 );
	}

	private static function retry_deletes() {
		$ids = get_posts(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => 'any',
				'posts_per_page' => 20,
				'fields'         => 'ids',
				'meta_query'     => array( array( 'key' => '_zjm_gbp_delete_failed', 'value' => '1' ) ),
			)
		);
		foreach ( $ids as $id ) {
			self::delete_for_job( $id );
		}
		return '';
	}

	/* ---------- Connecting ---------- */

	public static function redirect_uri() {
		return admin_url( 'admin-post.php?action=zjm_gbp_back' );
	}

	public static function handle_connect() {
		self::need_admin();
		check_admin_referer( 'zjm_gbp_connect' );
		if ( ! self::has_client() ) {
			wp_die( esc_html__( 'Add ZJM_GOOGLE_CLIENT_ID and ZJM_GOOGLE_CLIENT_SECRET to wp-config.php first.', 'zest-job-map' ) );
		}
		$url = add_query_arg(
			array(
				'client_id'     => rawurlencode( ZJM_GOOGLE_CLIENT_ID ),
				'redirect_uri'  => rawurlencode( self::redirect_uri() ),
				'response_type' => 'code',
				'scope'         => rawurlencode( self::SCOPE ),
				'access_type'   => 'offline',
				'prompt'        => 'consent',
				'state'         => wp_create_nonce( 'zjm_gbp_state' ),
			),
			self::AUTH_URL
		);
		wp_redirect( $url ); // phpcs:ignore WordPress.Security.SafeRedirect -- Google's own sign-in page
		exit;
	}

	/**
	 * Google sends the office back here. The refresh token is shown once, to be pasted into wp-config.php;
	 * it is not saved anywhere by the plugin.
	 */
	public static function handle_back() {
		self::need_admin();
		$state = isset( $_GET['state'] ) ? sanitize_text_field( wp_unslash( $_GET['state'] ) ) : '';
		if ( ! wp_verify_nonce( $state, 'zjm_gbp_state' ) ) {
			wp_die( esc_html__( 'This link has run out. Press "Connect Google" again.', 'zest-job-map' ) );
		}
		if ( ! empty( $_GET['error'] ) ) {
			wp_die( esc_html( 'Google said: ' . sanitize_text_field( wp_unslash( $_GET['error'] ) ) ) );
		}
		$code = isset( $_GET['code'] ) ? sanitize_text_field( wp_unslash( $_GET['code'] ) ) : '';
		$r    = wp_remote_post(
			self::TOKEN_URL,
			array(
				'timeout' => 20,
				'body'    => array(
					'code'          => $code,
					'client_id'     => ZJM_GOOGLE_CLIENT_ID,
					'client_secret' => ZJM_GOOGLE_CLIENT_SECRET,
					'redirect_uri'  => self::redirect_uri(),
					'grant_type'    => 'authorization_code',
				),
			)
		);
		$json = is_wp_error( $r ) ? array() : json_decode( wp_remote_retrieve_body( $r ), true );
		if ( empty( $json['refresh_token'] ) ) {
			wp_die( esc_html( 'Google did not give a refresh token. ' . ( is_wp_error( $r ) ? $r->get_error_message() : ( isset( $json['error_description'] ) ? $json['error_description'] : '' ) ) ) );
		}
		$line = "define( 'ZJM_GOOGLE_REFRESH_TOKEN', '" . $json['refresh_token'] . "' );";
		$html = '<h1>' . esc_html__( 'Google is connected', 'zest-job-map' ) . '</h1>'
			. '<p>' . esc_html__( 'Copy this line into wp-config.php, above "That\'s all, stop editing". It is shown only this once and is not saved by the plugin.', 'zest-job-map' ) . '</p>'
			. '<p><textarea readonly rows="3" style="width:100%;font-family:monospace" onclick="this.select()">' . esc_textarea( $line ) . '</textarea></p>'
			. '<p>' . esc_html__( 'Then go back to Settings and press "Load my Google profiles".', 'zest-job-map' ) . '</p>'
			. '<p><a class="button button-primary" href="' . esc_url( admin_url( 'admin.php?page=zjm-settings' ) ) . '">' . esc_html__( 'Back to Settings', 'zest-job-map' ) . '</a></p>';
		nocache_headers();
		wp_die( $html, esc_html__( 'Google is connected', 'zest-job-map' ), array( 'response' => 200 ) ); // phpcs:ignore WordPress.Security.EscapeOutput -- built from escaped parts
	}

	/** Read every profile the Google account can manage, with address and pin; keep the office's ticks. */
	public static function handle_load() {
		self::need_admin();
		check_admin_referer( 'zjm_gbp_load' );
		$back = admin_url( 'admin.php?page=zjm-settings' );
		try {
			$found = self::fetch_locations();
		} catch ( Exception $e ) {
			self::back( $back, 'Could not load profiles: ' . $e->getMessage(), true );
		}
		$was = array();
		foreach ( self::locations( false ) as $loc ) {
			$was[ $loc['path'] ] = ! empty( $loc['on'] );
		}
		foreach ( $found as $i => $loc ) {
			$found[ $i ]['on'] = isset( $was[ $loc['path'] ] ) ? $was[ $loc['path'] ] : true;
		}
		ZJM_Settings::set( 'gbp_locations', $found );
		self::back( $back, count( $found ) . ' Google profile(s) found. Untick any that should not get posts, then Save.' );
	}

	/** Same notice the plugin's other screens use. */
	private static function back( $url, $msg, $error = false ) {
		set_transient( 'zjm_notice_' . get_current_user_id(), array( $msg, $error ), 60 );
		wp_safe_redirect( $url );
		exit;
	}

	public static function fetch_locations() {
		$out      = array();
		$accounts = self::api( 'GET', self::ACCOUNTS );
		if ( $accounts['code'] >= 400 ) {
			throw new Exception( $accounts['error'] );
		}
		foreach ( isset( $accounts['json']['accounts'] ) ? $accounts['json']['accounts'] : array() as $acct ) {
			$page = '';
			do {
				$url = self::INFO . $acct['name'] . '/locations?pageSize=100&readMask=name,title,storefrontAddress,latlng' . ( $page ? '&pageToken=' . rawurlencode( $page ) : '' );
				$r   = self::api( 'GET', $url );
				if ( $r['code'] >= 400 ) {
					throw new Exception( $r['error'] );
				}
				foreach ( isset( $r['json']['locations'] ) ? $r['json']['locations'] : array() as $l ) {
					$a     = isset( $l['storefrontAddress'] ) ? $l['storefrontAddress'] : array();
					$lines = isset( $a['addressLines'] ) ? implode( ', ', $a['addressLines'] ) : '';
					$out[] = array(
						// Posts live under the v4 path: accounts/{a}/locations/{l}.
						'path'    => $acct['name'] . '/' . $l['name'],
						'title'   => sanitize_text_field( isset( $l['title'] ) ? $l['title'] : $l['name'] ),
						'address' => sanitize_text_field( trim( $lines . ( isset( $a['locality'] ) ? ', ' . $a['locality'] : '' ), ', ' ) ),
						'lat'     => isset( $l['latlng']['latitude'] ) ? (float) $l['latlng']['latitude'] : '',
						'lng'     => isset( $l['latlng']['longitude'] ) ? (float) $l['latlng']['longitude'] : '',
					);
				}
				$page = isset( $r['json']['nextPageToken'] ) ? $r['json']['nextPageToken'] : '';
			} while ( $page );
		}
		return $out;
	}

	/* ---------- HTTP ---------- */

	private static function access_token() {
		if ( self::$token ) {
			return self::$token;
		}
		if ( ! self::connected() ) {
			throw new Exception( 'Google is not connected.' );
		}
		$r = wp_remote_post(
			self::TOKEN_URL,
			array(
				'timeout' => 20,
				'body'    => array(
					'client_id'     => ZJM_GOOGLE_CLIENT_ID,
					'client_secret' => ZJM_GOOGLE_CLIENT_SECRET,
					'refresh_token' => ZJM_GOOGLE_REFRESH_TOKEN,
					'grant_type'    => 'refresh_token',
				),
			)
		);
		if ( is_wp_error( $r ) ) {
			throw new Exception( 'Google sign-in did not answer: ' . $r->get_error_message() );
		}
		$json = json_decode( wp_remote_retrieve_body( $r ), true );
		if ( empty( $json['access_token'] ) ) {
			throw new Exception( 'Google sign-in failed (' . ( isset( $json['error'] ) ? $json['error'] : wp_remote_retrieve_response_code( $r ) ) . '). Press "Connect Google" again and replace the line in wp-config.php.' );
		}
		self::$token = $json['access_token'];
		return self::$token;
	}

	/**
	 * One call. Returns code, json and a short error. Throws when the trouble is not about the thing asked for
	 * (no answer, sign-in, rate limit, Google down), so the caller stops instead of marking a job as refused.
	 */
	private static function api( $method, $url, $body = null ) {
		$args = array(
			'method'  => $method,
			'timeout' => 30,
			'headers' => array( 'Authorization' => 'Bearer ' . self::access_token() ),
		);
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body']                    = wp_json_encode( $body );
		}
		$r = wp_remote_request( $url, $args );
		if ( is_wp_error( $r ) ) {
			throw new Exception( 'Google did not answer: ' . $r->get_error_message() );
		}
		$code = (int) wp_remote_retrieve_response_code( $r );
		$json = json_decode( wp_remote_retrieve_body( $r ), true );
		$json = is_array( $json ) ? $json : array();
		$msg  = isset( $json['error']['message'] ) ? sanitize_text_field( $json['error']['message'] ) : 'HTTP ' . $code;
		if ( 401 === $code || 403 === $code || 429 === $code || $code >= 500 ) {
			throw new Exception( 'Google: ' . $msg );
		}
		return array( 'code' => $code, 'json' => $json, 'error' => $msg );
	}

	private static function need_admin() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'zest-job-map' ) );
		}
	}
}
