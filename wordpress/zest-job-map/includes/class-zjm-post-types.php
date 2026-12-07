<?php
/**
 * The job post type and its lists. Jobs have no page of their own: they are cards on city and service pages,
 * so the post type is not publicly queryable and has no single URL.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Post_Types {

	const TYPE = 'zjm_job';

	/** Public fields: the only meta ever printed on the site or sent in a feed. */
	const PUBLIC_META = array(
		'zjm_neighborhood', 'zjm_city_name', 'zjm_lat', 'zjm_lng', 'zjm_city_only', 'zjm_visit_date',
		'zjm_home_type', 'zjm_where', 'zjm_tech_first', 'zjm_show_tech', 'zjm_writeup',
		'zjm_review_stars', 'zjm_review_text', 'zjm_review_name', 'zjm_show_review', 'zjm_photo_ids',
	);

	/**
	 * Private fields start with an underscore so WordPress hides them, and are never output:
	 * _zjm_fr_appointment_id, _zjm_fr_customer_id, _zjm_fr_upload_ids, _zjm_fr_service_desc, _zjm_tech_notes,
	 * _zjm_approved_by, _zjm_approved_at, _zjm_reject_reason, _zjm_gbp_post_id, _zjm_sensitive, _zjm_flags,
	 * _zjm_property_tag (one-way hash of the customer), _zjm_all_photo_ids, _zjm_gbp_wanted, _zjm_gbp_text
	 */

	public static function init() {
		add_action( 'init', array( __CLASS__, 'register' ) );
	}

	public static function register() {
		register_post_type(
			self::TYPE,
			array(
				'label'               => __( 'Jobs', 'zest-job-map' ),
				'public'              => false,
				'publicly_queryable'  => false,
				'exclude_from_search' => true,
				'show_ui'             => false, // the plugin's own Jobs screens are used instead
				'show_in_rest'        => false,
				'rewrite'             => false,
				'query_var'           => false,
				'supports'            => array( 'title', 'editor', 'author' ),
				'capability_type'     => 'post',
			)
		);

		$tax_args = array(
			'public'            => false,
			'show_ui'           => false,
			'show_in_rest'      => false,
			'rewrite'           => false,
			'hierarchical'      => false,
		);
		register_taxonomy( 'zjm_city', self::TYPE, $tax_args + array( 'label' => __( 'Job cities', 'zest-job-map' ) ) );
		register_taxonomy( 'zjm_service', self::TYPE, $tax_args + array( 'label' => __( 'Job services', 'zest-job-map' ) ) );
		register_taxonomy( 'zjm_pest', self::TYPE, $tax_args + array( 'label' => __( 'Job pests', 'zest-job-map' ) ) );

		register_post_status( 'zjm_rejected', array( 'label' => __( 'Rejected', 'zest-job-map' ), 'public' => false, 'internal' => true ) );
		register_post_status( 'zjm_takendown', array( 'label' => __( 'Taken down', 'zest-job-map' ), 'public' => false, 'internal' => true ) );
	}

	/** Statuses the queue shows as tabs, with their labels. */
	public static function tabs() {
		return array(
			'pending'       => __( 'Pending', 'zest-job-map' ),
			'publish'       => __( 'Live', 'zest-job-map' ),
			'zjm_rejected'  => __( 'Rejected', 'zest-job-map' ),
			'zjm_takendown' => __( 'Taken down', 'zest-job-map' ),
		);
	}
}
