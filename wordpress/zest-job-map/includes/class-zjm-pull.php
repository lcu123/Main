<?php
/**
 * The hourly pull: finished FieldRoutes visits with customer-visible photos become pending jobs in the office queue.
 *
 * Steps, all reads (this plugin never writes to FieldRoutes):
 *  1. document/search for photos added since the last pull; keep showCustomer = 1 (FieldRoutes ignores that as a filter).
 *  2. appointment/get; keep completed visits (status "1").
 *  3. customer/get for city, zip and map point only, customerFlag/get for the opt-out flag.
 *  4. serviceType/get, mapped to a public service name; unmapped or switched-off types are skipped and logged.
 *  5. employee/get for the tech's first name, review/search for the visit's review.
 *  6. One job per property and service per repeat_days; properties the office skipped are never pulled again.
 *  7. document/get for the file links; photos copied and stripped now, because the links die.
 *  8. Map point blurred before it is saved; the true point is never stored.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Pull {

	const LOG_TABLE     = 'zjm_sync_log';
	const LOCK          = 'zjm_pull_lock';
	const SKIP_OPTION   = 'zjm_skip_properties';
	const JOBS_PER_RUN  = 25;   // most visits started in one run
	const TIME_BUDGET   = 45;   // seconds: no new visit is started after this, so a web request never times out
	const MORE_HOOK     = 'zjm_pull_more'; // one-off run a minute later while a backlog is left, or after "Pull now"

	private static $started = 0.0;
	private static $left    = false;

	public static function create_log_table() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$table   = $wpdb->prefix . self::LOG_TABLE;
		$charset = $wpdb->get_charset_collate();
		dbDelta(
			"CREATE TABLE $table (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				started_at datetime NOT NULL,
				finished_at datetime NULL,
				trigger_by varchar(20) NOT NULL DEFAULT 'cron',
				calls int(11) NOT NULL DEFAULT 0,
				found int(11) NOT NULL DEFAULT 0,
				created int(11) NOT NULL DEFAULT 0,
				skipped int(11) NOT NULL DEFAULT 0,
				result varchar(20) NOT NULL DEFAULT 'running',
				notes longtext NULL,
				PRIMARY KEY  (id),
				KEY started_at (started_at)
			) $charset;"
		);
	}

	public static function run_cron() {
		self::run( 'cron' );
	}

	/**
	 * @param string $trigger cron or office.
	 * @return array Summary for the log and the admin notice.
	 */
	public static function run( $trigger = 'cron' ) {
		if ( ! ZJM_Settings::fr_configured() ) {
			return array( 'result' => 'not_set_up', 'notes' => array( 'FieldRoutes keys are not in wp-config.php.' ) );
		}
		if ( get_transient( self::LOCK ) ) {
			return array( 'result' => 'busy', 'notes' => array( 'A pull is already running.' ) );
		}
		set_transient( self::LOCK, time(), 15 * MINUTE_IN_SECONDS );
		self::$started = microtime( true );
		self::$left    = false;
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 900 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}

		global $wpdb;
		$table = $wpdb->prefix . self::LOG_TABLE;
		$wpdb->insert( $table, array( 'started_at' => current_time( 'mysql' ), 'trigger_by' => $trigger ) );
		$log_id = (int) $wpdb->insert_id;

		$fr  = new ZJM_FR_Client();
		$sum = array( 'found' => 0, 'created' => 0, 'skipped' => 0, 'notes' => array(), 'result' => 'ok' );
		try {
			self::pull( $fr, $sum );
		} catch ( Exception $e ) {
			$sum['result']  = 'error';
			$sum['notes'][] = $e->getMessage();
		}
		delete_transient( self::LOCK );

		$wpdb->update(
			$table,
			array(
				'finished_at' => current_time( 'mysql' ),
				'calls'       => $fr->calls,
				'found'       => $sum['found'],
				'created'     => $sum['created'],
				'skipped'     => $sum['skipped'],
				'result'      => $sum['result'],
				'notes'       => implode( "\n", array_slice( $sum['notes'], 0, 200 ) ),
			),
			array( 'id' => $log_id )
		);
		ZJM_Settings::set( 'last_run', current_time( 'mysql' ) );
		if ( self::$left && 'ok' === $sum['result'] ) {
			self::schedule_more( 60 ); // a backlog clears in minutes, not hours
		}
		return $sum;
	}

	/** Run a pull in the background soon, without making anyone wait for it. */
	public static function schedule_more( $delay = 0 ) {
		if ( ! wp_next_scheduled( self::MORE_HOOK ) ) {
			wp_schedule_single_event( time() + $delay, self::MORE_HOOK );
		}
		if ( 0 === $delay && function_exists( 'spawn_cron' ) ) {
			spawn_cron(); // start it now; the server cron also picks it up within 15 minutes
		}
	}

	public static function run_more() {
		self::run( 'catch-up' );
	}

	public static function running() {
		return (bool) get_transient( self::LOCK );
	}

	private static function pull( ZJM_FR_Client $fr, array &$sum ) {
		$since = ZJM_Settings::get( 'last_pull' );
		if ( ! $since ) {
			$since = ZJM_Settings::get( 'pull_start' ) . ' 00:00:00';
		}

		// 1. Photos added since the last pull.
		$docs = $fr->search_rows( 'document', array( 'dateAdded' => array( 'operator' => '>', 'value' => $since ) ), 'uploadIDs' );
		$by_appt = array();
		$newest  = $since;
		foreach ( $docs as $d ) {
			$added = (string) ( isset( $d['dateAdded'] ) ? $d['dateAdded'] : '' );
			if ( $added > $newest ) {
				$newest = $added;
			}
			$appt = (int) ( isset( $d['appointmentID'] ) ? $d['appointmentID'] : 0 );
			if ( '1' !== (string) ( isset( $d['showCustomer'] ) ? $d['showCustomer'] : '' ) || $appt <= 0 ) {
				continue;
			}
			$by_appt[ $appt ][] = $d;
		}
		$sum['found'] = count( $by_appt );
		if ( ! $by_appt ) {
			ZJM_Settings::set( 'last_pull', $newest );
			return;
		}

		// Visits already in WordPress are left alone (a second run, or a later photo on the same visit).
		foreach ( array_keys( $by_appt ) as $appt ) {
			if ( self::job_for_appointment( $appt ) ) {
				unset( $by_appt[ $appt ] );
			}
		}

		// Oldest visit first, and only so many per run.
		uasort(
			$by_appt,
			function ( $a, $b ) {
				return strcmp( self::max_added( $a ), self::max_added( $b ) );
			}
		);
		$later   = array_slice( $by_appt, self::JOBS_PER_RUN, null, true );
		$by_appt = array_slice( $by_appt, 0, self::JOBS_PER_RUN, true );

		if ( ! $by_appt ) {
			ZJM_Settings::set( 'last_pull', $newest );
			return;
		}

		// 2. Completed visits only.
		$appts = array();
		foreach ( $fr->get_rows( 'appointment', array_keys( $by_appt ), 'appointmentIDs' ) as $a ) {
			if ( '1' === (string) $a['status'] ) {
				$appts[ (int) $a['appointmentID'] ] = $a;
			}
		}
		$handled = array();
		foreach ( array_keys( $by_appt ) as $id ) {
			if ( ! isset( $appts[ $id ] ) ) {
				$sum['skipped']++;
				$sum['notes'][] = "Visit $id: not completed.";
				$handled[ $id ] = true;
			}
		}
		if ( ! $appts ) {
			ZJM_Settings::set( 'last_pull', self::next_start( $newest, $by_appt, $handled, $later, $sum ) );
			return;
		}

		// 3–5. Everything else in one batch per kind.
		$cust_ids  = array_unique( array_map( 'intval', wp_list_pluck( $appts, 'customerID' ) ) );
		$customers = self::index( $fr->get_rows( 'customer', $cust_ids, 'customerIDs' ), 'customerID' );
		$opted_out = self::opted_out( $fr, $cust_ids );

		$type_ids = array_unique( array_map( 'intval', wp_list_pluck( $appts, 'type' ) ) );
		$types    = self::index( $fr->get_rows( 'serviceType', $type_ids, 'typeIDs' ), 'typeID' );

		$tech_ids = array();
		foreach ( $appts as $a ) {
			$tech_ids[] = (int) ( isset( $a['servicedBy'] ) ? $a['servicedBy'] : 0 );
		}
		$techs = self::index( $fr->get_rows( 'employee', array_filter( $tech_ids ), 'employeeIDs' ), 'employeeID' );

		$reviews = array();
		foreach ( $fr->search_rows( 'review', array( 'appointmentIDs' => array_keys( $appts ) ), 'feedbackIDs' ) as $r ) {
			$reviews[ (int) $r['appointmentID'] ] = $r;
		}

		$skip_props = (array) get_option( self::SKIP_OPTION, array() );
		$repeat     = (int) ZJM_Settings::get( 'repeat_days' );

		// 7. File links for the photos still in play.
		$upload_ids = array();
		foreach ( $appts as $id => $a ) {
			foreach ( $by_appt[ $id ] as $d ) {
				$upload_ids[] = (int) $d['uploadID'];
			}
		}
		$links = array();
		foreach ( $fr->get_rows( 'document', $upload_ids, 'uploadIDs', array( 'includeDocumentLink' => 1 ) ) as $d ) {
			$links[ (int) $d['uploadID'] ] = self::link_of( $d );
		}

		$unmapped = array();
		foreach ( $appts as $id => $a ) {
			$cid  = (int) $a['customerID'];
			$cust = isset( $customers[ $cid ] ) ? $customers[ $cid ] : null;
			$type = isset( $types[ (int) $a['type'] ] ) ? $types[ (int) $a['type'] ] : null;
			$desc = $type ? trim( (string) $type['description'] ) : '';
			$why  = null;

			$public = ZJM_Settings::public_service( $desc );
			$tag    = ZJM_Privacy::property_tag( $cid );
			if ( ! $cust ) {
				$why = 'customer not found';
			} elseif ( isset( $opted_out[ $cid ] ) ) {
				$why = 'customer opted out of website photos';
			} elseif ( in_array( $tag, $skip_props, true ) ) {
				$why = 'office skipped this property';
			} elseif ( null === $public ) {
				$why = 'service type not shown on the site';
				$unmapped[ $desc ] = true;
			} elseif ( ! is_numeric( $cust['lat'] ) || ! is_numeric( $cust['lng'] ) || 0.0 === (float) $cust['lat'] ) {
				$why = 'no map point on the customer';
			} elseif ( self::recent_job( $tag, $public, $repeat, $a ) ) {
				$why = "same property and service in the last $repeat days";
			}
			if ( $why ) {
				$sum['skipped']++;
				$sum['notes'][] = "Visit $id: $why.";
				$handled[ $id ] = true;
				continue;
			}
			if ( microtime( true ) - self::$started > self::TIME_BUDGET ) {
				break; // the rest is left for the next run
			}
			$handled[ $id ] = true;

			try {
				self::create_job( $a, $cust, $desc, $public, $tag, $by_appt[ $id ], $links, $techs, isset( $reviews[ $id ] ) ? $reviews[ $id ] : null );
				$sum['created']++;
			} catch ( Exception $e ) {
				$sum['skipped']++;
				$sum['notes'][] = "Visit $id: " . $e->getMessage();
			}
		}
		if ( $unmapped ) {
			$sum['notes'][] = 'Service types not shown on the site: ' . implode( ', ', array_keys( $unmapped ) );
		}

		ZJM_Settings::set( 'last_pull', self::next_start( $newest, $by_appt, $handled, $later, $sum ) );
	}

	/**
	 * Where the next pull starts: just before the oldest photo of any visit not handled yet, so nothing is missed.
	 * Visits already handled are not made twice: a job's FieldRoutes visit ID is checked before anything is made.
	 */
	private static function next_start( $newest, array $by_appt, array $handled, array $later, array &$sum ) {
		$left = $later;
		foreach ( $by_appt as $id => $group ) {
			if ( empty( $handled[ $id ] ) ) {
				$left[ $id ] = $group;
			}
		}
		if ( ! $left ) {
			return $newest;
		}
		$cut = null;
		foreach ( $left as $group ) {
			foreach ( $group as $d ) {
				$cut = ( null === $cut || $d['dateAdded'] < $cut ) ? $d['dateAdded'] : $cut;
			}
		}
		self::$left     = true;
		$sum['notes'][] = count( $left ) . ' visits wait for the next run, a minute from now.';
		return gmdate( 'Y-m-d H:i:s', strtotime( $cut ) - 1 );
	}

	private static function create_job( $a, $cust, $desc, $public, $tag, $docs, $links, $techs, $review ) {
		$id        = (int) $a['appointmentID'];
		$inside    = '1' === (string) ( isset( $a['servicedInterior'] ) ? $a['servicedInterior'] : '' );
		$sensitive = ZJM_Settings::is_sensitive( $desc, $public, $inside );
		$city      = ucwords( strtolower( trim( (string) $cust['city'] ) ) );
		$date      = substr( (string) ( ! empty( $a['dateCompleted'] ) ? $a['dateCompleted'] : $a['date'] ), 0, 10 );
		$notes     = trim( (string) ( isset( $a['notes'] ) ? $a['notes'] : '' ) );

		$cell = $sensitive ? (float) ZJM_Settings::get( 'city_blur_miles' ) : (float) ZJM_Settings::get( 'blur_miles' );
		$min  = $sensitive ? $cell / 2 : (float) ZJM_Settings::get( 'min_offset_miles' );
		list( $lat, $lng ) = ZJM_Privacy::blur( $cust['lat'], $cust['lng'], 'appt-' . $id, $cell, $min );

		$flags = array();
		if ( $sensitive ) {
			$flags[] = 'sensitive';
		}
		if ( '' === $notes ) {
			$flags[] = 'no_tech_notes';
		} elseif ( ZJM_Privacy::looks_like_address( $notes ) ) {
			$flags[] = 'notes_name_a_street';
		}
		if ( $review ) {
			$flags[] = 'review';
		}

		$post_id = wp_insert_post(
			array(
				'post_type'   => ZJM_Post_Types::TYPE,
				'post_status' => 'pending',
				'post_title'  => $public . ( $city ? ' in ' . $city : '' ),
				'post_date'   => current_time( 'mysql' ),
			),
			true
		);
		if ( is_wp_error( $post_id ) ) {
			throw new ZJM_FR_Error( $post_id->get_error_message() );
		}

		$tech_id = (int) ( isset( $a['servicedBy'] ) ? $a['servicedBy'] : 0 );
		$first   = isset( $techs[ $tech_id ] ) ? trim( (string) $techs[ $tech_id ]['fname'] ) : '';

		$meta = array(
			'zjm_neighborhood'      => $city, // the office can change it to a neighborhood at review
			'zjm_city_name'         => $city,
			'zjm_lat'               => $lat,
			'zjm_lng'               => $lng,
			'zjm_city_only'         => $sensitive ? 1 : 0,
			'zjm_visit_date'        => $date,
			'zjm_home_type'         => '',
			'zjm_where'             => $inside ? 'Inside and outside' : 'Outside',
			'zjm_tech_first'        => $first,
			'zjm_show_tech'         => 0,
			'zjm_writeup'           => '',
			'zjm_show_review'       => 0,
			'zjm_photo_ids'         => array(),
			'_zjm_fr_appointment_id' => $id,
			'_zjm_fr_customer_id'   => (int) $a['customerID'],
			'_zjm_property_tag'     => $tag,
			'_zjm_fr_service_desc'  => $desc,
			'_zjm_tech_notes'       => $notes,
			'_zjm_sensitive'        => $sensitive ? 1 : 0,
			'_zjm_flags'            => $flags,
			'_zjm_gbp_wanted'       => $sensitive ? 0 : 1,
		);
		if ( $review ) {
			$last = trim( (string) ( isset( $cust['lname'] ) ? $cust['lname'] : '' ) );
			$meta['zjm_review_stars'] = (int) $review['starRating'];
			$meta['zjm_review_text']  = trim( (string) $review['feedback'] );
			$meta['zjm_review_name']  = trim( trim( (string) $cust['fname'] ) . ' ' . ( $last ? strtoupper( $last[0] ) . '.' : '' ) );
		}
		foreach ( $meta as $k => $v ) {
			update_post_meta( $post_id, $k, $v );
		}
		wp_set_object_terms( $post_id, $city, 'zjm_city' );
		wp_set_object_terms( $post_id, $public, 'zjm_service' );

		// Photos: copied now, metadata stripped, then tagged with the blurred point. A visit with no photo that copies is not kept.
		$max    = (int) ZJM_Settings::get( 'max_photos' );
		$photos = array();
		$stem   = sanitize_title( $public . '-' . $city . '-ca-' . str_replace( '-', '', $date ) );
		$n      = 0;
		$errors = array();
		foreach ( $docs as $d ) {
			$uid = (int) $d['uploadID'];
			if ( empty( $links[ $uid ] ) || count( $photos ) >= $max ) { // copy only as many as a card can use
				continue;
			}
			try {
				$photos[] = ZJM_Photos::copy( $links[ $uid ], $post_id, $stem . '-' . ( ++$n ), $lat, $lng );
			} catch ( Exception $e ) {
				$errors[] = $e->getMessage();
			}
		}
		if ( ! $photos ) {
			wp_delete_post( $post_id, true );
			throw new ZJM_FR_Error( 'no photo could be copied' . ( $errors ? ' (' . $errors[0] . ')' : '' ) );
		}
		update_post_meta( $post_id, '_zjm_fr_upload_ids', wp_list_pluck( $docs, 'uploadID' ) );
		update_post_meta( $post_id, '_zjm_all_photo_ids', $photos );            // everything copied; the office picks
		update_post_meta( $post_id, 'zjm_photo_ids', array_slice( $photos, 0, $max ) );
		return $post_id;
	}

	/** Customers carrying the opt-out flag, matched by name on the flag code or value. */
	private static function opted_out( ZJM_FR_Client $fr, array $cust_ids ) {
		$want = strtolower( trim( (string) ZJM_Settings::get( 'optout_flag' ) ) );
		$out  = array();
		if ( '' === $want ) {
			return $out;
		}
		foreach ( $fr->get_rows( 'customerFlag', $cust_ids, 'customerIDs' ) as $f ) {
			$code  = strtolower( trim( (string) ( isset( $f['flag'] ) ? $f['flag'] : '' ) ) );
			$value = strtolower( trim( (string) ( isset( $f['flagValue'] ) ? $f['flagValue'] : '' ) ) );
			if ( $code === $want || $value === $want ) {
				$out[ (int) $f['customerID'] ] = true;
			}
		}
		return $out;
	}

	private static function link_of( array $d ) {
		foreach ( array( 'documentLink', 'link', 'documentURL', 'url' ) as $k ) {
			if ( ! empty( $d[ $k ] ) && is_string( $d[ $k ] ) && 0 === strpos( $d[ $k ], 'http' ) ) {
				return $d[ $k ];
			}
		}
		return '';
	}

	public static function job_for_appointment( $appt_id ) {
		$ids = get_posts(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => 'any',
				'posts_per_page' => 1,
				'fields'         => 'ids',
				'meta_key'       => '_zjm_fr_appointment_id', // phpcs:ignore WordPress.DB.SlowDBQuery
				'meta_value'     => (int) $appt_id,           // phpcs:ignore WordPress.DB.SlowDBQuery
			)
		);
		return $ids ? (int) $ids[0] : 0;
	}

	/** A pending or live job for this property and service within $days of this visit. */
	private static function recent_job( $tag, $public, $days, $appt ) {
		if ( $days <= 0 ) {
			return false;
		}
		$visit = substr( (string) ( ! empty( $appt['dateCompleted'] ) ? $appt['dateCompleted'] : $appt['date'] ), 0, 10 );
		$from  = gmdate( 'Y-m-d', strtotime( $visit ) - $days * DAY_IN_SECONDS );
		$ids   = get_posts(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => array( 'pending', 'draft', 'publish' ),
				'posts_per_page' => 1,
				'fields'         => 'ids',
				'tax_query'      => array( array( 'taxonomy' => 'zjm_service', 'field' => 'name', 'terms' => $public ) ), // phpcs:ignore WordPress.DB.SlowDBQuery
				'meta_query'     => array( // phpcs:ignore WordPress.DB.SlowDBQuery
					array( 'key' => '_zjm_property_tag', 'value' => $tag ),
					array( 'key' => 'zjm_visit_date', 'value' => $from, 'compare' => '>=' ),
				),
			)
		);
		return (bool) $ids;
	}

	private static function index( array $rows, $key ) {
		$out = array();
		foreach ( $rows as $r ) {
			if ( isset( $r[ $key ] ) ) {
				$out[ (int) $r[ $key ] ] = $r;
			}
		}
		return $out;
	}

	private static function max_added( array $group ) {
		$m = '';
		foreach ( $group as $d ) {
			$m = max( $m, (string) $d['dateAdded'] );
		}
		return $m;
	}

	/** Never pull this property again. */
	public static function skip_property( $tag ) {
		$list = (array) get_option( self::SKIP_OPTION, array() );
		if ( ! in_array( $tag, $list, true ) ) {
			$list[] = $tag;
			update_option( self::SKIP_OPTION, $list, false );
		}
	}

	public static function recent_log( $limit = 20 ) {
		global $wpdb;
		$table = $wpdb->prefix . self::LOG_TABLE;
		return $wpdb->get_results( $wpdb->prepare( "SELECT * FROM $table ORDER BY id DESC LIMIT %d", $limit ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL
	}
}
