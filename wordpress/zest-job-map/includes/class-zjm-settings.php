<?php
/**
 * Settings, stored in one option. Secrets are never here: they live in wp-config.php.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Settings {

	const OPTION = 'zjm_settings';

	/**
	 * Public service name => words that match a FieldRoutes service type description (case-insensitive "contains").
	 * The first rule that matches wins, so "Never" is first. A type that matches nothing is skipped and listed in the log.
	 */
	public static function default_service_map() {
		return array(
			array( 'public' => 'skip', 'on' => false, 'match' => array( 'reservice', 'manager visit', 'technician task', 'balance forward', 'technician tip', 'test' ) ),
			array( 'public' => 'Rodent Exclusion', 'on' => true, 'match' => array( 'pest exclusion' ) ),
			array( 'public' => 'Bed Bug Treatment', 'on' => true, 'match' => array( 'bed bug' ) ),
			array( 'public' => 'Mosquito, Flea and Tick', 'on' => true, 'match' => array( 'mosquito' ) ),
			array( 'public' => 'Bed Weed Control', 'on' => true, 'match' => array( 'bed weed', 'total protection bwc' ) ),
			array( 'public' => 'Aeration and Seeding', 'on' => true, 'match' => array( 'aeration', 'seeding' ) ),
			array( 'public' => 'Sprinkler Repair', 'on' => true, 'match' => array( 'irrigation' ) ),
			array( 'public' => 'Lawn Fertilization and Weed Control', 'on' => true, 'match' => array( 'lawn care essential', 'lawn plan', 'lcp fertilization', 'pre-emergent', 'fungicide', 'lawn' ) ),
			array( 'public' => 'General Pest Control', 'on' => true, 'match' => array( 'general pest', 'one time pest', 'pest essentials', 'pest plus', 'pest plan', 'home shield', 'total protection', 'commercial' ) ),
			array( 'public' => 'Yard Work', 'on' => false, 'match' => array( 'yard maintenance', 'leaf', 'trimming', 'weed pulling', 'clean up', 'sod', 'bark' ) ),
		);
	}

	public static function defaults() {
		return array(
			'pull_start'        => gmdate( 'Y-m-d', time() - 90 * DAY_IN_SECONDS ), // first pull reaches back 90 days
			'last_pull'         => '',                                               // FieldRoutes dateAdded of the newest photo seen
			'blur_miles'        => 0.5,
			'min_offset_miles'  => 0.25,
			'city_blur_miles'   => 3.0,
			'sensitive_words'   => array( 'bed bug', 'roach' ),
			'optout_flag'       => 'No Website Photos',
			'repeat_days'       => 30,
			'max_photos'        => 6,
			'service_map'       => self::default_service_map(),
		);
	}

	public static function seed_defaults() {
		if ( false === get_option( self::OPTION, false ) ) {
			add_option( self::OPTION, self::defaults(), '', false );
		}
	}

	public static function all() {
		$saved = get_option( self::OPTION, array() );
		return array_merge( self::defaults(), is_array( $saved ) ? $saved : array() );
	}

	public static function get( $key ) {
		$all = self::all();
		return isset( $all[ $key ] ) ? $all[ $key ] : null;
	}

	public static function set( $key, $value ) {
		$all         = self::all();
		$all[ $key ] = $value;
		update_option( self::OPTION, $all, false );
	}

	/**
	 * Map a FieldRoutes service type description to a public service name, or null to skip it.
	 */
	public static function public_service( $description ) {
		$d = strtolower( (string) $description );
		foreach ( self::get( 'service_map' ) as $rule ) {
			foreach ( $rule['match'] as $word ) {
				if ( '' !== $word && false !== strpos( $d, strtolower( $word ) ) ) {
					return ( $rule['on'] && 'skip' !== $rule['public'] ) ? $rule['public'] : null;
				}
			}
		}
		return null;
	}

	/** True when the job must get a city-level pin and no Google post by default. */
	public static function is_sensitive( $service_description, $public_service, $inside ) {
		$d = strtolower( $service_description . ' ' . $public_service );
		foreach ( (array) self::get( 'sensitive_words' ) as $word ) {
			if ( false !== strpos( $d, strtolower( $word ) ) ) {
				return true;
			}
		}
		// Indoor rodent work is sensitive too.
		return $inside && 'Rodent Exclusion' === $public_service;
	}

	public static function fr_configured() {
		return defined( 'ZJM_FR_BASE_URL' ) && defined( 'ZJM_FR_AUTH_KEY' ) && defined( 'ZJM_FR_AUTH_TOKEN' );
	}
}
