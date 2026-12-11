/*******************************************************************************
 * GIGWA - Genotype Investigator for Genome Wide Analyses
 * Copyright (C) 2016 - 2019, <CIRAD> <IRD>
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU Affero General Public License, version 3 as published by
 * the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more
 * details.
 *
 * See <http://www.gnu.org/licenses/agpl.html> for details about GNU General
 * Public License V3.
 *******************************************************************************/
var minimumProcessQueryIntervalUnit = 500;
var chart = null;
var displayedRangeIntervalCount = getIntervalCountFromLocalStorage();
var dataBeingLoaded = false;
let localmin, localmax, prevRanges = [];
let chartJsonKeys;
let colorTab = ['#396AB1', '#DA7C30', '#3E9651', '#CC2529', '#535154', '#6B4C9A', '#922428', '#948B3D'];
var currentChartType = null;
let progressTimeoutId = null;
let chartRequestCount = 0;	// identifies the latest chart request: responses to earlier ones (superseded or aborted) are ignored
let activeProgressPoll = null;	// identifies the current progress polling loop (see startProcess()): any other one stops at its next step
var emptyResponseCountsByProcess = [];
var cachedResults;
var callSetIds = [], additionalCallSetIds = [];
let displayedChartResult = null;	// the response the displayed chart was drawn from (may hold more series than are drawn)
const chartTypes = new Map();
let processID;

async function chartIndSelectionChanged() {
	callSetIds = [];
	additionalCallSetIds = [];
	const groupOption = $("#plotGroupingSelectionMode").val();
	let selectedValues = $("select#plotGroupingMetadataValues").val();
	if (selectedValues == null) {
		selectedValues = [];
		$("input.showHideSeriesBox:checked").prop("checked", false);
	}
	let usingSmartSelect = typeof $('select[multiple]#plotGroupingMetadataValues').smartColorMultiSelect !== 'undefined';
	let groups;
	if (usingSmartSelect) {
	    let rawGroups = $("#plotGroupingMetadataValues").smartColorMultiSelect('getColorGroups');
	    if (Array.isArray(rawGroups))
	        groups = rawGroups.map(g => Array.isArray(g) ? g : [g]);
	    else if (rawGroups && typeof rawGroups === "object")
	        groups = Object.values(rawGroups);
	    else
	        groups = selectedValues.map(v => [v]);
	}
	else
	    groups = selectedValues.map(v => [v]);

	let minRequiredGroups = currentChartType == "fst" ? 2 : currentChartType == null || (currentChartType == "density" && $("input.showHideSeriesBox:checked").length == 0 ? 0 : 1);
	$('#indSelectionCount').html("&nbsp;");
	if (groups.length > 0) {
		$('#indSelectionCount').html("<span class='timer'></span>");
		if (groupOption != "__") {
			let workWithSamples = $('#workWithSamples').is(':checked');
			let selectedIndividuals = getSelectedIndividuals();

			// Create array of promises for all AJAX calls
			const ajaxPromises = [];
			groups.forEach((groupValues, groupIndex) => {
			    groupValues.forEach(value => {
			        var filters = {};
			        if (workWithSamples) {
			            let filterVals = {};
			            filterVals[groupOption.startsWith("ind.") ? groupOption.substring(4) : groupOption] = [value];
			            filters[groupOption.startsWith("ind.") ? "individual" : "sample"] = filterVals;
			        }
					else
			            filters[groupOption] = [value];

			        ajaxPromises.push(
			            $.ajax({
			                url: (workWithSamples ? filterSamplesUsingMetadata : filterIndividualsUsingMetadata) + '/' + getChartModule() + "?projIDs=" + getProjectId().map(id => id.substring(1 + id.lastIndexOf(idSep))).join(","),
			                type: "POST",
			                contentType: "application/json;charset=utf-8",
			                headers: { ...buildHeader(token, $('#assembly').val(), $('#workWithSamples').is(':checked')), "excludeMetadata": true },
			                data: JSON.stringify(filters)
			            }).then(resp => ({
			                groupIndex: groupIndex,
			                response: resp
			            }))
			        );
			    });
			});

			// Wait for all requests to complete
			Promise.all(ajaxPromises).then(results => {
			    callSetIds = [];
			    additionalCallSetIds = [];
			    results.forEach(({groupIndex, response}) => {
			        if (groupIndex > 0 && additionalCallSetIds.length < groupIndex)
			            additionalCallSetIds.push([]);
			        let targetGroup = groupIndex === 0 ? callSetIds : additionalCallSetIds[groupIndex - 1];
			        response.forEach(callset => {
			            if (selectedIndividuals.length === 0 || selectedIndividuals.includes(callset.id))
			                targetGroup.push(referenceset + idSep + callset.id);
			        });
			    });
			    updateIndSelectionCount();
			});
		}
		else {
			if (currentChartType == "fst" && typeof areGroupsOverlapping != "undefined" && areGroupsOverlapping(groups)) {
				alert("Fst groups are overlapping, please change selection!");
				$('#indSelectionCount').html("&nbsp;");
				$('#showChartButton').prop('disabled', true);
				return;
			}

			const results = await Promise.all(currentChartType == "fst" ? groups.map(g => getSelectedIndividuals(g, true)) : [getSelectedIndividuals(selectedValues, true)]);
			if (groupOption != "__") {
				let emptyGroups = [];
				for (let i = 0; i < results.length; i++)
					if (results[i].length == 0) {
						emptyGroups.push(groups[i]);
						$("#plotGroupingMetadataValues option[value='" + groups[i] + "']").prop("disabled", true).prop("selected", false);
					}
				if (emptyGroups.length > 0) {
					alert("No biological entities found for group(s): " + emptyGroups.join(", ") + "; consequently disabled from the selection list.");
					groups = groups.filter(g => !emptyGroups.includes(g));
				}
			}
			callSetIds = results[0];
			additionalCallSetIds = results.length > 1 ? results.slice(1) : [];

			updateIndSelectionCount();
		}
	}
	$('#showChartButton').prop('disabled', groups.length < minRequiredGroups);

	function updateIndSelectionCount() {
		let allCallsetIDs = new Set(callSetIds.length > 0 || (groupOption != "__") ? callSetIds : (typeof getCallsetIDsWhenNoneExplicitlySelected != "undefined" ? getCallsetIDsWhenNoneExplicitlySelected() : []));
		for (let i = 0; additionalCallSetIds != null && i < additionalCallSetIds.length; i++)
			additionalCallSetIds[i].forEach(cs => allCallsetIDs.add(cs));
		$('#indSelectionCount').text("(" + allCallsetIDs.size + " biological entities selected)");
	}
}

function initializeChartDisplay() {
	if (typeof getChartDistinctSequenceList == "undefined") {
		alert("getChartDistinctSequenceList() is not defined!");
		return;
	}
	if (typeof getChartDistinctTypes == "undefined") {
		alert("getChartDistinctTypes() is not defined!");
		return;
	}
	if (typeof buildHeader == "undefined") {
		alert("buildHeader() is not defined!");
		return;
	}
	if (typeof getChartModule == "undefined") {
		alert("getChartModule() is not defined!");
		return;
	}
	if (typeof getChartDensityDataURL == "undefined") {
		alert("getChartDensityDataURL() is not defined!");
		return;
	}
	if (typeof generateChartProcessID == "undefined") {
		alert("generateChartProcessID() is not defined!");
		return;
	}
	if (typeof buildChartDataPayLoad == "undefined") {
		alert("buildChartDataPayLoad() is not defined!");
		return;
	}
	if (typeof getChartIndividualGroupsBasedOnMainUISelection == "undefined") {
		alert("getChartIndividualGroupsBasedOnMainUISelection() is not defined!");
		return;
	}
	if (typeof getSelectedIndividuals == "undefined") {
		alert("getSelectedIndividuals() is not defined!");
		return;
	}
	if (abortUrl == null) {
		alert("abortUrl is not defined!");
		return;
	}
	if (progressUrl == null) {
		alert("progressUrl is not defined!");
		return;
	}

	const timerIconStyle = document.createElement('style');
	timerIconStyle.textContent = '.timer{width:16px;height:16px;border:2px solid;border-radius:50%;display:inline-block;position:relative}.timer::after{content:"";position:absolute;width:1px;height:5px;background:currentColor;top:1px;left:50%;animation:r 1s linear infinite;transform-origin:bottom}@keyframes r{to{transform:rotate(360deg)}}';
	document.head.appendChild(timerIconStyle);
	
	if ($("#plotGroupingMetadataValues").length == 0)
		chartIndSelectionChanged();
	localmin = null;
	localmax = null;
	dataBeingLoaded = false;
	processID = generateChartProcessID();
	const potentialChartTypes = [
		{
			key: "density",
			value: {
				displayName: "Density",
				queryURLFunction: "getChartDensityDataURL",
				title: "Distribution of {{totalVariantCount}} {{displayedVariantType}} variants on sequence {{displayedSequence}}",
				subtitle: "The value provided for a position is the number of variants around it in an interval of size {{intervalSize}}",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "Variants in interval",
					enableMarker: false,
					lineWidth: 2
				}],
				onLoad: function() {
					if ($("#plotGroupingSelectionMode").length == 1)
						updateAvailableGroups();
				},
				buildCustomisation: function(fVcfFieldSeriesAvailable) {
					if (!fVcfFieldSeriesAvailable)	// individuals only matter to VCF field series here
						return "";

					let groupingOptions = getGroupingOptions();
					if (groupingOptions == "")
						return "";

					return (
						'<div class="col-md-3">' +
						'<div class="margin-top"><span class="bold">Biological entities accounted for </span><select id="plotGroupingSelectionMode" onchange="updateAvailableGroups();">' + groupingOptions + '</select></div><div id="indSelectionCount"></div>' +
						'</div>' +
						'<div id="plotMetadata" class="col-md-3"><b>... refine if you wish</b>' +
						(typeof getChartGroupSelectionDescTitle != "undefined" ? ' <img id="chartGroupSelectionDesc" style="cursor:pointer; cursor:hand;" src="images/magnifier.gif" title="' + getChartGroupSelectionDescTitle() + '"/>' : '') +
						'<br/><select id="plotGroupingMetadataValues" multiple size="7" style="min-width:165px;" onchange="chartIndSelectionChanged();"></select>' +
						'</div>');
				}
			}
		},
		{
			key: "tstv",
			value: {
				displayName: "Ts/Tv ratio",
				queryURLFunction: "getChartTsTvDataURL",
				title: "Transition / transversion ratio of bi-allelic SNPs on sequence {{displayedSequence}}",
				subtitle: "Transitions (A\u2194G, C\u2194T) divided by transversions among SNPs in an interval of size {{intervalSize}} around each point",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "Ts/Tv ratio",
					enableMarker: true
				}, {
					name: "SNPs in interval",
					enableMarker: false,
					lineWidth: 1
				}],
				variantType: "SNP",	// the variant type list is locked to it while this chart is selected
				enableCondition: function() {
					if ($("#chartVariantTypeList option[value='SNP']").length == 0)
						return "The Ts/Tv ratio applies to SNPs, and the current selection holds none";
				},
				buildCustomisation: function() {	// alleles alone are involved (not genotypes): no individual selection to offer
					return '<div class="col-md-3" title="Ts/Tv only depends on the alleles of SNPs, not on genotypes: it is the same whatever individuals are selected. Typical values are around 2.0-2.1 for whole-genome data, and higher in coding regions (~2.8-3.3 for exome data); markedly lower values may reveal false-positive SNP calls.">' +
						'<b>Fade intervals with fewer than</b> <input type="number" id="tsTvMinTransversions" min="1" step="1" value="10" style="width:60px;" onchange="applyTsTvFading()" /> <b>transversions</b>, their ratio being unreliable: its precision mostly depends on the number of transversions (about &plusmn;50% with 5, &plusmn;35% with 10, &plusmn;25% with 20), whatever the number of SNPs' +
						'<div class="margin-top">The dashed line shows the overall Ts/Tv ratio over the displayed range</div>' +
						'</div>';
				},
				customiseSeries: function(seriesIndex, seriesOptions, axisOptions) {	// done before the chart is drawn, which redrawing it afterwards would double
					if (seriesIndex == 1) {	// SNP counts: light columns, each covering its interval, behind the ratio's points
						Object.assign(seriesOptions, { type: "column", opacity: .3, pointPadding: 0, groupPadding: 0, borderWidth: 0, zIndex: 0 });
						return;
					}

					seriesOptions.zIndex = 1;
					const overall = getTsTvTotals();
					if (overall.transversions > 0) {
						const ratio = (overall.snps - overall.transversions) / overall.transversions;
						axisOptions.plotLines = [{
							value: ratio,
							color: "#CC0000",
							dashStyle: "Dash",
							width: 1,
							zIndex: 3,
							label: { text: "Overall Ts/Tv ratio: " + Highcharts.numberFormat(ratio, 2) + " (" + Highcharts.numberFormat(overall.snps, 0, ".", " ") + " SNPs)", align: "right", x: -5, style: { color: "#CC0000" } }
						}];
					}
					// faded points are passed as objects: lift Highcharts' turboThreshold (1000 by default), above which such series are not drawn at all
					seriesOptions.turboThreshold = 0;
					seriesOptions.data = buildTsTvRatioData(seriesOptions.data);
					seriesOptions.tooltip = { pointFormatter: function() {
						return '<span style="color:' + this.series.color + '">\u25CF</span> ' + this.series.name + ': <b>' + Highcharts.numberFormat(this.y, 2) + '</b> (' + this.ts + ' transition' + (this.ts == 1 ? '' : 's') + ', ' + this.tv + ' transversion' + (this.tv == 1 ? '' : 's') + ')<br/>';
					} };
				}
			}
		},
		{
			key: "maf",
			value: {
				displayName: "MAF distribution",
				queryURLFunction: "getChartMafDataURL",
				title: "MAF values for {{displayedVariantType}} variants on sequence {{displayedSequence}}",
				subtitle: "MAF values averaged in an interval of size {{intervalSize}} around each point (only accounting for bi-allelic variants)",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "MAF * 100",
					enableMarker: true
				}],
				enableCondition: function() {
					if (typeof ploidy != "undefined" && ploidy != 2)
						return "Ploidy levels other than 2 are not supported";
				},
				onLoad: function() {
					updateAvailableGroups();
				},
				buildCustomisation: function() {
					let groupingOptions = getGroupingOptions();
					if (groupingOptions == "")
						return "";

					return (
						'<div class="col-md-3">' +
						'<div class="margin-top" style="display:' + (typeof getGenotypeInvestigationMode !== "undefined" ? "block" : "none") + ';"><span class="bold">Biological entities accounted for </span><select id="plotGroupingSelectionMode" onchange="updateAvailableGroups();">' + groupingOptions + '</select></div><div id="indSelectionCount"></div>' +
						'</div>' +
						'<div id="plotMetadata" class="col-md-3"><b>... refine if you wish</b>' +
						(typeof getChartGroupSelectionDescTitle != "undefined" ? ' <img id="chartGroupSelectionDesc" style="cursor:pointer; cursor:hand;" src="images/magnifier.gif" title="' + getChartGroupSelectionDescTitle() + '"/>' : '') +
						'<br/><select id="plotGroupingMetadataValues" multiple size="7" style="min-width:165px;" onchange="chartIndSelectionChanged();"></select>' +
						'</div>');
				}
			}
		},
		{
			key: "missingData",
			value: {
				displayName: "Missing data distribution",
				queryURLFunction: "getChartMissingDataURL",
				title: "Missing data percentage for {{displayedVariantType}} variants on sequence {{displayedSequence}}",
				subtitle: "Missing data percentage averaged in an interval of size {{intervalSize}} around each point",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "Missing data percentage",
					enableMarker: true
				}],
				enableCondition: function() {
					if (typeof ploidy != "undefined" && ploidy != 2)
						return "Ploidy levels other than 2 are not supported";
				},
				onLoad: function() {
					updateAvailableGroups();
				},
				buildCustomisation: function() {
					let groupingOptions = getGroupingOptions();
					if (groupingOptions == "")
						return "";

					return (
						'<div class="col-md-3">' +
						'<div class="margin-top" style="display:' + (typeof getGenotypeInvestigationMode !== "undefined" ? "block" : "none") + ';"><span class="bold">Biological entities accounted for </span><select id="plotGroupingSelectionMode" onchange="updateAvailableGroups();">' + groupingOptions + '</select></div><div id="indSelectionCount"></div>' +
						'</div>' +
						'<div id="plotMetadata" class="col-md-3"><b>... refine if you wish</b>' +
						(typeof getChartGroupSelectionDescTitle != "undefined" ? ' <img id="chartGroupSelectionDesc" style="cursor:pointer; cursor:hand;" src="images/magnifier.gif" title="' + getChartGroupSelectionDescTitle() + '"/>' : '') +
						'<br/><select id="plotGroupingMetadataValues" multiple size="7" style="min-width:165px;" onchange="chartIndSelectionChanged();"></select>' +
						'</div>');
				}
			}
		},
		{
			key: "hetz",
			value: {
				displayName: "Heterozygosity distribution",
				queryURLFunction: "getChartHeterozygosityDataURL",
				title: "Heterozygosity percentage for {{displayedVariantType}} variants on sequence {{displayedSequence}}",
				subtitle: "Heterozygosity percentage averaged in an interval of size {{intervalSize}} around each point",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "Heterozygosity percentage",
					enableMarker: true
				}],
				enableCondition: function() {
					if (typeof ploidy != "undefined" && ploidy != 2)
						return "Ploidy levels other than 2 are not supported";
				},
				onLoad: function() {
					updateAvailableGroups();
				},
				buildCustomisation: function() {
					let groupingOptions = getGroupingOptions();
					if (groupingOptions == "")
						return "";

					return (
						'<div class="col-md-3">' +
						'<div class="margin-top" style="display:' + (typeof getGenotypeInvestigationMode !== "undefined" ? "block" : "none") + ';"><span class="bold">Biological entities accounted for </span><select id="plotGroupingSelectionMode" onchange="updateAvailableGroups();">' + groupingOptions + '</select></div><div id="indSelectionCount"></div>' +
						'</div>' +
						'<div id="plotMetadata" class="col-md-3"><b>... refine if you wish</b>' +
						(typeof getChartGroupSelectionDescTitle != "undefined" ? ' <img id="chartGroupSelectionDesc" style="cursor:pointer; cursor:hand;" src="images/magnifier.gif" title="' + getChartGroupSelectionDescTitle() + '"/>' : '') +
						'<br/><select id="plotGroupingMetadataValues" multiple size="7" style="min-width:165px;" onchange="chartIndSelectionChanged();"></select>' +
						'</div>');
				}
			}
		},
		{
			key: "fst",
			value: {
				displayName: "Fst",
				queryURLFunction: "getChartFstDataURL",
				title: "Fst value for {{displayedVariantType}} variants on sequence {{displayedSequence}}",
				subtitle: "Weir and Cockerham Fst estimate calculated between selected groups and averaged in an interval of size {{intervalSize}} around each point (only accounting for bi-allelic variants)",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "Fst estimate",
					enableMarker: true
				}],
				enableCondition: function() {
					if (typeof getGenotypeInvestigationMode != "undefined" && getGenotypeInvestigationMode() < 2 && !gotMetaData)
						return "Fst can only be calculated with several groups of individuals. You need to define investigation groups or upload metadata.";
					if (typeof areGroupsOverlapping != "undefined" && areGroupsOverlapping() && !gotMetaData)
						return "Investigation groups are overlapping";
					if (typeof ploidy != "undefined" && ploidy != 2)
						return "Ploidy levels other than 2 are not supported";
				},
				onLoad: function() {
					updateAvailableGroups();
				},
				buildCustomisation: function() {
					let groupingOptions = getGroupingOptions();
					if (groupingOptions == "")
						return "";

					return ('<div class="col-md-3"><input type="checkbox" id="showFstThreshold" onchange="displayOrHideThreshold(this.checked)" /> <label for="showFstThreshold">Show FST significance threshold</label><br/>with value <input id="fstThreshold" style="width:60px; margin-bottom:20px;" type="number" min="0" max="1" step="0.01" value="0.10" onchange="setFstThreshold()" class="margin-bottom" />' +
						'<div class="margin-top" style="display:' + (typeof getGenotypeInvestigationMode !== "undefined" ? "block" : "none") + ';"><span class="bold">Group FST by </span><select id="plotGroupingSelectionMode" onchange="updateAvailableGroups();">' + groupingOptions + '</select></div><div id="indSelectionCount"></div>' +
						'</div>' +
						'<div id="plotMetadata" class="col-md-3"><b>... values defining groups (2 or more)</b>' +
						(typeof getChartGroupSelectionDescTitle != "undefined" ? ' <img id="chartGroupSelectionDesc" style="cursor:pointer; cursor:hand;" src="images/magnifier.gif" title="' + getChartGroupSelectionDescTitle() + '"/>' : '') +
						'<br/><select id="plotGroupingMetadataValues" multiple size="7" style="min-width:165px;" onchange="chartIndSelectionChanged();"></select>' +
						'</div>');
				},
				onDisplay: function() {
					displayOrHideThreshold(document.getElementById("showFstThreshold").checked);
				}
			}
		},
		{
			key: "tajimad",
			value: {
				displayName: "Tajima's D",
				queryURLFunction: "getChartTajimaDDataURL",
				title: "Tajima's D values for {{displayedVariantType}} variants on sequence {{displayedSequence}}",
				subtitle: "Tajima's D values averaged in an interval of size {{intervalSize}} around each point (only accounting for bi-allelic variants)",
				xAxisTitle: "Positions on selected sequence",
				series: [{
					name: "Tajima's D",
					enableMarker: true
				}, {
					name: "Segregating sites",
					enableMarker: true
				}],
				enableCondition: function() {
					if (typeof ploidy != "undefined" && ploidy != 2)
						return "Ploidy levels other than 2 are not supported";
				},
				onLoad: function() {
					updateAvailableGroups();
				},
				buildCustomisation: function() {
					let groupingOptions = getGroupingOptions();
					if (groupingOptions == "")
						return "";

					return ('<div class="col-md-3">' +
						'<div class="margin-top"><span class="bold">Biological entities accounted for </span><select id="plotGroupingSelectionMode" onchange="updateAvailableGroups();">' + groupingOptions + '</select></div><div id="indSelectionCount"></div>' +
						'</div>' +
						'<div id="plotMetadata" class="col-md-3"><b>... refine if you wish</b>' +
						(typeof getChartGroupSelectionDescTitle != "undefined" ? ' <img id="chartGroupSelectionDesc" style="cursor:pointer; cursor:hand;" src="images/magnifier.gif" title="' + getChartGroupSelectionDescTitle() + '"/>' : '') +
						'<br/><select id="plotGroupingMetadataValues" multiple size="7" style="min-width:165px;" onchange="chartIndSelectionChanged();"></select>' +
						'</div>');
				}
			}
		}
	];

	potentialChartTypes.forEach(item => {
		const functionName = item.value.queryURLFunction;
		if (typeof window[functionName] === 'function') {
			item.value.queryURL = window[functionName]();
			delete item.value.queryURLFunction; // Remove the function name as it's no longer needed
			chartTypes.set(item.key, item.value);
		}
	});

	$('div#chartContainer').html(
	    '<div id="densityChartArea" style="min-width: 350px; height: 415px; margin: 10px auto; overflow-x: auto; white-space: nowrap;"></div>' +
	    '<div id="additionalCharts" style="display: none;"></div>'
	);
	let selectedSequences = getChartDistinctSequenceList(), selectedTypes = getChartDistinctTypes();
	// unplaced variants (empty sequence name) cannot be charted along a sequence: leave them out (a selection holding only such variants
	// leaves the list empty, rather than falling back to every sequence: note that [""] == "" in JavaScript)
	const sequences = (selectedSequences == null || selectedSequences.length == 0 ? ($('#Sequences').selectmultiple('option') || []) : selectedSequences).filter(seq => isPlacedSequence(seq));
	feedSequenceSelectAndLoadVariantTypeList(sequences,
		selectedTypes == "" ? $('#variantTypes option').map(function() { return $(this).val(); }).get() : selectedTypes);

	if ($("#plotGroupingMetadataValues").length > 0)
		chartIndSelectionChanged();	// in case groups changed at the main UI level 
}

/** @return false for the empty sequence name that unplaced variants are attached to */
function isPlacedSequence(seq) {
	return seq != null && String(seq).trim() != "";
}

const UNPLACED_ONLY_MESSAGE = "The current selection only holds unplaced variants (with no sequence): charts, which are drawn along a sequence, cannot be displayed for them.";

/** @return the sequence selected for charts, or null (after telling the user) if there is none, i.e. if only unplaced variants are selected */
function getChartSequence() {
	const seq = $("select#chartSequenceList").val();
	if (isPlacedSequence(seq))
		return seq;
	showUnplacedOnlyMessage();
	alert(UNPLACED_ONLY_MESSAGE);
	return null;
}

function showUnplacedOnlyMessage() {
	$("#densityChartArea").html($("<p style='margin:20px; font-weight:bold;'></p>").text(UNPLACED_ONLY_MESSAGE));
}

function getGroupingOptions() {
	let options = typeof getGenotypeInvestigationMode !== "undefined" && getGenotypeInvestigationMode() == 0 ? "" : '<option value="__">- Investigated groups -</option>';
	if (typeof getChartCallSetMetadataFields !== "undefined") {
		const fields = getChartCallSetMetadataFields().slice();
		fields.sort();
		fields.forEach(function(field) {
			options += '<option value="' + field + '">' + field + '</option>';
		});
	}
	return options;
}

function feedSequenceSelectAndLoadVariantTypeList(sequences, types) {
	const headerHtml = ('<div id="resetZoom" value="Zoom out" style="display:none; float:right; margin-top:5px; height:25px;"><input value="Zoom out" type="button" onclick="displayChart(prevRanges.length == 0 ? null : prevRanges[prevRanges.length - 1][0], prevRanges.length == 0 ? null : prevRanges[prevRanges.length - 1][1]);">&nbsp;<input value="Reset zoom" type="button" onclick="displayChart();"></div>' +
		'<div id="densityLoadProgress" style="position:absolute; margin:10px; right:250px; font-weight:bold;">&nbsp;</div>' +
		'<form><div style="padding:3px; width:100%; background-color:#f0f0f0; padding-left:5px;" class="chartDataSelection">' +
		'Data to display: <select id="chartTypeList" style="margin-right:20px; height:25px;" onchange="applyChartType();"></select>' +
		'Sequence: <select id="chartSequenceList" style="margin-right:20px; height:25px;" onchange="cachedResults = {}; loadChart();"></select>' +
		'Variant type: <select id="chartVariantTypeList" style="height: 25px;" onchange="if (options.length > 2) loadChart();"><option value="">ANY</option></select>' +
		'</div></form>');
	$(headerHtml).insertBefore('div#densityChartArea');
	for (let key in types)	// before evaluating enable conditions, which may depend on them
		$("#chartVariantTypeList").append("<option value='" + types[key] + "'>" + types[key] + "</option>");

	let allowedCharts = [];
	for (const [key, info] of chartTypes) {
		if (info.enableCondition !== undefined) {
			if (info.enableCondition() == null)
				allowedCharts.push(key);
		} else {
			allowedCharts.push(key);
		}
		$("#chartTypeList").append("<option value='" + key + "'>" + info.displayName + "</option>");
	}
	if (currentChartType === null || !allowedCharts.includes(currentChartType)) {
		currentChartType = allowedCharts[0];
	}
	$("#chartTypeList").val(currentChartType);
	const chartInfo = chartTypes.get(currentChartType);

	for (let key in sequences)
		if (isPlacedSequence(sequences[key]))
			$("#chartSequenceList").append("<option value='" + sequences[key] + "'>" + sequences[key] + "</option>");
	if ($("#chartSequenceList option").length == 0)
		showUnplacedOnlyMessage();
}

function buildCustomisationDiv(chartInfo) {
	var vcfMetadataSelectionHTML = "";
	if (typeof getChartSearchableVcfFieldListURL !== "undefined" && typeof getChartVcfFieldDataURL !== "undefined")
		$.ajax({    // load searchable annotations
			url: getChartSearchableVcfFieldListURL() + '/' + encodeURIComponent(getProjectId()),
			type: "GET",
			dataType: "json",
			async: false,
			contentType: "application/json;charset=utf-8",
			headers: token == null ? {} : { "Authorization": "Bearer " + token },
			success: function(jsonResult) {
				i = 0;
				for (var key in jsonResult) {
					let fieldName = jsonResult[key];
					if (i == 0)
						vcfMetadataSelectionHTML += '<div class="col-md-3" id="vcfFieldPlots"><p align="center">Additional series based on VCF genotype metadata:</p>';
					vcfMetadataSelectionHTML += '<div><input id="chartVCFSeries_' + fieldName + '" type="checkbox" style="margin-top:0;" class="showHideSeriesBox" onchange="displayOrHideSeries(\'' + fieldName + '\', this.checked, ' + (i + chartTypes.get(currentChartType).series.length) + ')"> <label style="font-weight:normal;" for="chartVCFSeries_' + fieldName + '">Average ' + fieldName + ' data</label></div>';
					i++;
				}
				if (i > 0)
					vcfMetadataSelectionHTML += '</div>';

			},
			error: function(xhr, ajaxOptions, thrownError) {
				handleError(xhr, thrownError);
			}
		});
	let customisationDivHTML = '<div style="position:absolute; margin-top:-45px; padding-left:10px; background-color:#fff;"><label for="widthMultiplier">Display width:</label>&nbsp;<select id="widthMultiplier" onchange="updateChartWidth()">';
	for (let i = 1; i <= 10; i++)
	    customisationDivHTML += '<option value="' + i + '">' + i + 'x screen</option>';
	customisationDivHTML += '</select></div>';

	customisationDivHTML += "<div class='panel panel-default container-fluid' style=\"width: 95%;\"><div class='row panel-body panel-grey shadowed-panel graphCustomization' style='min-height:120px;'>";
	customisationDivHTML += '<div class="pull-right"><button id="showChartButton" class="btn btn-success" onclick="displayOrAbort();" style="z-index:999; position:absolute; margin-top:70px; margin-left:-55px;">Show</button></div>';
	customisationDivHTML += '<div class="col-md-3"><p>Customisation options</p><b>Number of intervals</b> <input maxlength="4" size="4" type="text" id="intervalCount" value="' + displayedRangeIntervalCount + '" onchange="changeIntervalCount()"><br/>(between 50 and 5000)';
	customisationDivHTML += '</div>';

	customisationDivHTML += '<div id="chartTypeCustomisationOptions">';
	customisationDivHTML += vcfMetadataSelectionHTML;

	if (chartInfo.buildCustomisation !== undefined)	// told whether VCF field series are offered: they are not in the page yet, so it cannot look them up
		customisationDivHTML += chartInfo.buildCustomisation(vcfMetadataSelectionHTML != "");
	customisationDivHTML += '</div>'

	$("div#chartContainer div#additionalCharts").html(customisationDivHTML + "</div></div>");
}

function updateChartWidth() {
	const chartContainer = document.getElementById('densityChartArea');
	if (!chartContainer)
		return;

	const containerWidth = chartContainer.clientWidth;
	const requiredWidth = $('#widthMultiplier').val() * containerWidth;

    chartContainer.style.minWidth = '100%';
    chartContainer.style.overflowX = 'auto';
    chartContainer.style.whiteSpace = 'nowrap';

    if (chart) {
        // Ensure the x-axis covers the full range of data (redrawn by setSize() below: each redraw takes seconds with thousands of points)
        chart.xAxis[0].setExtremes(null, null, false, false);
        chart.setSize(requiredWidth, null, false);
        chart.reflow();
    }
}

window.addEventListener('resize', function() {
	updateChartWidth();
});

function displayOrAbort() {
	if (dataBeingLoaded) {
		abortOngoingOperation();
	} else {
		displayChart();
		setIntervalCountInLocalStorage();
	}
}

function setIntervalCountInLocalStorage() {
	localStorage.setItem("intervalCount", $('#intervalCount').val());
}

function getIntervalCountFromLocalStorage() {
	if (localStorage.getItem("intervalCount") != null)
		return localStorage.getItem("intervalCount");
	else
		return 1000;	// default
}

/**
 * Locks the variant type list to the given type, for charts only applying to it, or (if undefined) unlocks it,
 * restoring the type selected before it was locked
 */
function restrictChartVariantType(variantType) {
	const typeSelect = $("#chartVariantTypeList");
	if (variantType !== undefined) {
		if (typeSelect.data("unrestrictedValue") === undefined)
			typeSelect.data("unrestrictedValue", typeSelect.val());
		typeSelect.find("option").each(function() { $(this).prop("disabled", this.value != variantType); });
		typeSelect.val(variantType);
	} else {
		typeSelect.find("option").prop("disabled", false);
		if (typeSelect.data("unrestrictedValue") !== undefined) {
			typeSelect.val(typeSelect.data("unrestrictedValue"));
			typeSelect.removeData("unrestrictedValue");
		}
	}
}

function applyChartType() {
	cachedResults = {};
	currentChartType = $("#chartTypeList").val();
	const chartInfo = chartTypes.get(currentChartType);

	if (chartInfo.enableCondition !== undefined) {
		const failMessage = chartInfo.enableCondition();
		if (failMessage !== undefined) {
			restrictChartVariantType(undefined);
			$("#additionalCharts").hide();
			$("#densityChartArea").html("<h3>Chart type unavailable</h3><p>" + failMessage + "</p></h3>");
			return;
		} else {
			$("#densityChartArea").empty();
		}
	}
	restrictChartVariantType(chartInfo.variantType);
	$("#additionalCharts").show();

	if (chart != null) {
		chart.destroy();
		chart = null;
	}

	buildCustomisationDiv(chartInfo);
	if (chartInfo.onLoad !== undefined)
		chartInfo.onLoad();
	if (currentChartType == "fst" && typeof $('select[multiple]#plotGroupingMetadataValues').smartColorMultiSelect !== 'undefined') {
		$('select[multiple]#plotGroupingMetadataValues').smartColorMultiSelect();
		$("#plotGroupingMetadataValues").parent().find("button.scms-toggle-icon").on("click", chartIndSelectionChanged);
	}
	loadChart();
}

function loadChart(minPos, maxPos) {
	var zoomApplied = minPos != null && maxPos != null;
	if (zoomApplied)
		displayChart(minPos, maxPos);
	else
		$("div#chartContainer div#additionalCharts").show();
}

function displayChart(minPos, maxPos) {
	if (minPos == null)
		prevRanges = [];
	else {
		let zoomingOut = parseInt(minPos) < localmin || parseInt(maxPos) > localmax;
		if (zoomingOut)
			prevRanges.pop();
		else if (!isNaN(localmin) && (prevRanges.length == 0 || localmin != minPos || localmax != maxPos))
			prevRanges.push([localmin, localmax]);
	}

	// a zoom level change (zooming in or out, or back to the whole sequence) brings the display width back to 1x: applied by updateChartWidth() once the new data is displayed
	if (minPos != null || (localmin != null && !isNaN(localmin)))
		$('#widthMultiplier').val(1);

	localmin = parseInt(minPos);
	localmax = parseInt(maxPos);

	const chartInfo = chartTypes.get(currentChartType);

	var zoomApplied = minPos != null && maxPos != null;
	$("#resetZoom").toggle(zoomApplied);

	// the server tracks all of a client's chart requests under the same process ID: the new request must only be sent once the abort is
	// acknowledged, otherwise the abort may reach the server after the new request started, and cancel it too
	const pendingAbort = dataBeingLoaded ? abortOngoingOperation() : null;

	if (chart != null) {
		if (zoomApplied) {
			chart.showLoading("Zooming in...");
		} else if (!dataBeingLoaded) {
			chart.destroy();
			chart = null;
		}
	}

	// Set the interval count until the next chart reload
	let tempValue = parseInt($('#intervalCount').val());
	if (isNaN(tempValue))
		displayedRangeIntervalCount = 5000;
	else if (tempValue > 5000)
		displayedRangeIntervalCount = 5000;
	else if (tempValue < 50)
		displayedRangeIntervalCount = 50;
	else
		displayedRangeIntervalCount = tempValue;

	var displayedSequence = getChartSequence();
	if (displayedSequence == null)
		return;
	var displayedVariantType = $("select#chartVariantTypeList").val();
	var dataPayLoad = buildChartDataPayLoad(displayedSequence, displayedVariantType);
	if (dataPayLoad === null)
		return;

	calculateObjectHash(dataPayLoad)
		.then(hash => {
			const requestNumber = ++chartRequestCount;
			processAborted = false;
			let cachedResult = cachedResults[hash];
			if (cachedResult != null) {
				displayResult(chartInfo, cachedResult, displayedVariantType, displayedSequence);
			}
			else $.when(pendingAbort).always(function() {
				if (requestNumber != chartRequestCount)
					return;	// superseded while waiting for the abort

				processAborted = false;	// set by the abort's acknowledgement
				let progressPoll;	// set below, before any callback may run
				$.ajax({
					url: chartInfo.queryURL + (processID == null ? "" : ("?processID=" + processID)),
					type: "POST",
					contentType: "application/json;charset=utf-8",
					headers: buildHeader(token, $('#assembly').val(), $('#workWithSamples').is(':checked')),
					data: JSON.stringify(dataPayLoad),
					success: function(jsonResult) {
						if (requestNumber != chartRequestCount || jsonResult == null || jsonResult.length == 0)
							return; // superseded or aborted

						cachedResults[hash] = jsonResult;
						displayResult(chartInfo, jsonResult, displayedVariantType, displayedSequence);
					},
					error: function(xhr, ajaxOptions, thrownError) {
						if (requestNumber == chartRequestCount && !processAborted)
							handleError(xhr, thrownError);
						if (progressPoll === activeProgressPoll)
							finishProcess();	// the server may not have been able to report the failure via the progress (otherwise the UI would keep waiting), unless another chart was launched meanwhile
					}
				});
				progressPoll = startProcess(processID);
			});
		})
		.catch(error => {
			console.error(error);
		});
}

async function calculateObjectHash(obj) {
	const utf8Encoder = new TextEncoder();
	const data = utf8Encoder.encode(JSON.stringify(obj));

	if (crypto.subtle == null)
		return adler32(data.toString());	// use workaround

	const buffer = await crypto.subtle.digest('SHA-256', data);
	const hashArray = Array.from(new Uint8Array(buffer));
	const hashHex = hashArray.map(byte => byte.toString(16).padStart(2, '0')).join('');
	return hashHex;
}

function adler32(str) {
	const MOD_ADLER = 65521;
	let a = 1, b = 0;

	for (let i = 0; i < str.length; i++) {
		a = (a + str.charCodeAt(i)) % MOD_ADLER;
		b = (b + a) % MOD_ADLER;
	}
	return (b << 16) | a;
}

function displayResult(chartInfo, jsonResult, displayedVariantType, displayedSequence) {
	//console.log(Object.keys(cachedResults));
	// for some reason HighCharts seems to fail (showing no graph at all) when fed with too many NaN values: replace them with null (in each series of multi-series results)
	for (const seriesResult of (chartInfo.series.length == 1 ? [jsonResult] : jsonResult))
		for (const key in seriesResult)
			if (seriesResult[key] === "NaN" || (typeof seriesResult[key] === 'number' && isNaN(seriesResult[key])))
				seriesResult[key] = null;
	
	displayedChartResult = jsonResult;
	chartJsonKeys = chartInfo.series.length == 1 ? Object.keys(jsonResult) : Object.keys(jsonResult[0]);	
	var intervalSize = parseInt(chartJsonKeys[1]) - parseInt(chartJsonKeys[0]);

	let totalVariantCount = 0;
	if (currentChartType == "density")
		for (let key of chartJsonKeys)
			totalVariantCount += jsonResult[key];

	chart = Highcharts.chart('densityChartArea', {
		chart: {
			type: 'spline',
			reflow: false,
			zoomType: 'x',
			marginRight: 0	// lets the plot area extend to the edge
		},
		title: {
			text: chartInfo.title.replace("{{totalVariantCount}}", totalVariantCount).replace("{{displayedVariantType}}", displayedVariantType).replace("{{displayedSequence}}", displayedSequence),
			align: 'left',
			x: 50,
		},
		subtitle: {
			text: isNaN(intervalSize) ? '' : chartInfo.subtitle.replace("{{intervalSize}}", intervalSize),
			align: 'left',
			x: 60,
		},
		legend: {	// not floating, so that Highcharts reserves room for it below the axis title, whatever the number and length of series names;
					// kept clear of the "Display width" selector laid over the chart's bottom left corner (items wrap onto several lines if needed)
			align: 'right',
			verticalAlign: 'bottom',
			width: Math.max(200, $('#densityChartArea').width() - 230),
		},
		xAxis: {
			categories: chartJsonKeys,
			title: {
				text: chartInfo.xAxisTitle,
				align: 'high',
			},
			events: {
				afterSetExtremes: function(e) {
					if ("zoom" == e.trigger) {   // reload for best resolution
						var xAxisDataArray = this.chart.series[0].data;
						var xMin = e.min == null ? null : xAxisDataArray[parseInt(e.min)].category;
						var xMax = e.max == null ? null : xAxisDataArray[parseInt(e.max)].category;
						displayChart(xMin, xMax);
						e.preventDefault();
					}
				}
			}
		},
		yAxis: {
			text: undefined,
			visible: false,
		},
		tooltip: {
			shared: true,
			crosshairs: true
		},
		plotOptions: {
			series: {
				marker: {
					radius: 3
				}
			},
			line: {
				dataLabels: {
					enabled: false
				},
				enableMouseTracking: true
			}
		},
		exporting: {
		    enabled: true,
		    buttons: {
				contextButton: {
					menuItems: ["viewFullscreen", "printChart",
						"separator",
						"downloadPNG", "downloadPDF", "downloadSVG",
						"separator",
						"downloadCSV", "downloadXLS",
						"separator",
						{
							text: 'Copy X-axis range to clipboard',
							onclick: function() {
								var xAxis = this.xAxis[0];
								var start = xAxis.categories[0];
								var end = xAxis.categories[xAxis.categories.length - 1];
								var text = `${start}-${end}`;
								var textArea = document.createElement('textarea');
								textArea.style.position = 'fixed';
								textArea.style.top = 0;
								textArea.style.left = 0;
								textArea.style.width = '2em';
								textArea.style.height = '2em';
								textArea.style.padding = 0;
								textArea.style.border = 'none';
								textArea.style.outline = 'none';
								textArea.style.boxShadow = 'none';
								textArea.style.background = 'transparent';
								textArea.value = text;
								document.body.appendChild(textArea);
								textArea.focus();
								textArea.select();
								try {
									document.execCommand('copy');
//									console.log('Copied to clipboard: ' + text);
								} catch (err) {
									console.log('Failed to copy text to clipboard: ' + text);
								}
								document.body.removeChild(textArea);
							}
						}],
						 align: 'left',
						 verticalAlign: 'top',
						 x: 0,
						 y: 0,
						 floating: true,
						 symbol: 'menu',
						 symbolFill: '#666666',
						 symbolStroke: '#666666',
						 symbolStrokeWidth: 3,
						 theme: {
						     fill: 'white',
						     stroke: 'none',
						     padding: 1,
						     zIndex: 100
						 }
				}
		    }
		}
	});

	for (let seriesIndex in chartInfo.series) {
		const series = chartInfo.series[seriesIndex];
		const seriesData = (chartInfo.series.length == 1) ? jsonResult : jsonResult[seriesIndex];
		const seriesValues = new Array();
		for (let key of chartJsonKeys)
			seriesValues.push(seriesData[key]);

		const axisOptions = {
			id: series.name,
			title: {
				text: undefined,  //series.yAxisTitle,
			},
			lineWidth: 3,
			lineColor: colorTab[seriesIndex],
		};
		const seriesOptions = {
			name: series.name,
			marker: {
				enabled: series.enableMarker,
			},
			lineWidth: series.lineWidth,
			color: colorTab[seriesIndex],
			data: seriesValues,
			yAxis: series.name,
		};
		if (chartInfo.customiseSeries !== undefined)
			chartInfo.customiseSeries(parseInt(seriesIndex), seriesOptions, axisOptions);

		// no redraw yet: with thousands of points (and their markers), each one takes seconds, and updateChartWidth() below redraws anyway
		chart.addAxis(axisOptions, false, false);
		chart.addSeries(seriesOptions, false);
	}

	$("div#chartContainer div#additionalCharts").toggle(!isNaN(intervalSize));
	if (!isNaN(intervalSize))
		$('input.showHideSeriesBox:checked').change();

	if (chartInfo.onDisplay !== undefined)
		chartInfo.onDisplay();

	updateChartWidth();
}

function addMetadataSeries(minPos, maxPos, fieldName, colorIndex) {
	if (typeof getChartSearchableVcfFieldListURL == "undefined" || typeof getChartVcfFieldDataURL == "undefined")
		return;

	localmin = minPos;
	localmax = maxPos;

	var displayedSequence = $("select#chartSequenceList").val();
	if (!isPlacedSequence(displayedSequence))
		return;	// the main chart was refused already
	var displayedVariantType = $("select#chartVariantTypeList").val();
	var dataPayLoad = buildChartDataPayLoad(displayedSequence, displayedVariantType);
	dataPayLoad["vcfField"] = fieldName;

	let mdProcessID = fieldName + "__" + processID;
	$.ajax({
		url: getChartVcfFieldDataURL() + (mdProcessID == null ? "" : ("?processID=" + mdProcessID)),
		type: "POST",
		contentType: "application/json;charset=utf-8",
		headers: buildHeader(token, $('#assembly').val(), $('#workWithSamples').is(':checked')),
		data: JSON.stringify(dataPayLoad),
		success: function(jsonResult) {
			if (jsonResult.length == 0)
				return;	// probably aborted

			var jsonKeys = Object.keys(jsonResult);
			var intervalSize = parseInt(jsonKeys[1]) - parseInt(jsonKeys[0]);

			var jsonValues = new Array();
			var totalVariantCount = 0;
			for (var i = 0; i < jsonKeys.length; i++) {
				jsonValues.push(jsonResult[jsonKeys[i]]);
				totalVariantCount += jsonResult[jsonKeys[i]];
				jsonKeys[i] = parseInt(parseInt(jsonKeys[i]) + intervalSize / 2);
			}
			chart.addAxis({ // Secondary yAxis
				id: fieldName,
				title: {
					text: "Average " + fieldName
				},
				lineWidth: 3,
				lineColor: colorTab[colorIndex],
				opposite: true,
			});
			chart.addSeries({
				name: "Average " + fieldName,
				type: 'spline',
				lineWidth: 1,
				color: colorTab[colorIndex],
				yAxis: fieldName,
				marker: {
					enabled: false
				},
				data: jsonValues
			});
			$('.showHideSeriesBox').prop('disabled', false);
			finishProcess();
		},
		error: function(xhr, ajaxOptions, thrownError) {
			handleError(xhr, thrownError);
			$('.showHideSeriesBox').prop('disabled', false);
			finishProcess();
		}
	});
	startProcess(mdProcessID);
}

function startProcess(processID) {
	// This is probably unnecessary in most cases, but it may avoid conflicts in certain synchronisation edge cases
	if (progressTimeoutId != null)
		clearTimeout(progressTimeoutId);
	dataBeingLoaded = true;

	$("#chartTypeList").prop("disabled", true);
	$("#chartSequenceList").prop("disabled", true);
	$("#chartVariantTypeList").prop("disabled", true);

	$("#showChartButton").removeClass("btn-success").addClass("btn-danger").html("Abort");

	// clearing the pending timeout is not enough to stop a previous loop, whose request may be in flight: it stops when superseded
	const progressPoll = {};
	activeProgressPoll = progressPoll;
	progressTimeoutId = setTimeout(function() { checkChartLoadingProgress(processID, progressPoll); }, minimumProcessQueryIntervalUnit);
	return progressPoll;
}

function finishProcess() {
	activeProgressPoll = null;	// stops the polling loop, including a request in flight
	if (progressTimeoutId != null) {
		clearTimeout(progressTimeoutId);
		progressTimeoutId = null;
	}

	if (dataBeingLoaded) {
		dataBeingLoaded = false;

		$("div#densityLoadProgress").html("");

		$("#chartTypeList").prop("disabled", false);
		$("#chartSequenceList").prop("disabled", false);
		$("#chartVariantTypeList").prop("disabled", false);

		$("#showChartButton").addClass("btn-success").removeClass("btn-danger").html("Show");
	}
}

/** @return the abort request (a promise) */
function abortOngoingOperation() {
	chartRequestCount++;	// the response to the aborted request, if any, must be ignored
	return $.ajax({
		url: abortUrl + (processID == null ? "" : ("?processID=" + processID)),
		type: "DELETE",
		headers: buildHeader(token, $('#assembly').val(), $('#workWithSamples').is(':checked')),
		success: function(jsonResult) {
			if (!jsonResult.processAborted)
				console.log("Unable to abort!");
			else
				processAborted = true;
			finishProcess();
		},
		error: function(xhr, ajaxOptions, thrownError) {
			handleError(xhr, thrownError);
		}
	});
}

/**
 * @param progressPoll the polling loop this call belongs to (see startProcess()): the loop stops as soon as it is no longer the active one,
 * otherwise it would keep polling, and could even end the newer process' display (finishProcess())
 */
function checkChartLoadingProgress(processID, progressPoll) {
	const isSuperseded = () => progressPoll !== undefined && progressPoll !== activeProgressPoll;
	const scheduleNextCheck = () => progressTimeoutId = setTimeout(function() { checkChartLoadingProgress(processID, progressPoll); }, minimumProcessQueryIntervalUnit);
	if (isSuperseded())
		return;

	let useToken = processID == null;
	if (useToken)
		processID = token;
	$.ajax({
		url: progressUrl + (useToken ? "" : ("?processID=" + processID)),
		type: "GET",
		contentType: "application/json;charset=utf-8",
		headers: buildHeader(token, $('#assembly').val()),
		success: function(jsonResult, textStatus, jqXHR) {
			if (isSuperseded())
				return;

			if (jsonResult == null && (typeof processAborted == "undefined" || !processAborted)) {
				if (emptyResponseCountsByProcess[processID] == null)
					emptyResponseCountsByProcess[processID] = 1;
				else
					emptyResponseCountsByProcess[processID]++;
				if (emptyResponseCountsByProcess[processID] > 10) {
					console.log("Giving up requesting progress for process " + processID);
					emptyResponseCountsByProcess[processID] = null;
				}
				else
					scheduleNextCheck();
			}
			else if (jsonResult != null && jsonResult['complete'] == true) {
				emptyResponseCountsByProcess[processID] = null;
				$('#progress').modal('hide');
				finishProcess();
			}
			else if (jsonResult != null && jsonResult['aborted'] == true) {
				processAborted = true;
				emptyResponseCountsByProcess[processID] = null;
				$('#progress').modal('hide');
				finishProcess();
			}
			else {
				if (jsonResult != null && jsonResult['error'] != null) {
					parent.totalRecordCount = 0;
					alert("Error occurred:\n\n" + jsonResult['error']);
					finishProcess();
					//$('#chartDialog').modal('hide');
					emptyResponseCountsByProcess[processID] = null;
				} else {
					if (jsonResult != null)
						$('div#densityLoadProgress').html(jsonResult['progressDescription']);
					scheduleNextCheck();
				}
			}
		},
		error: function(xhr, thrownError) {
			handleError(xhr, thrownError);
		}
	});
}

function displayOrHideSeries(fieldName, isChecked, colorIndex) {
	if (chart === null)
		return;

	if (isChecked && $("select#plotGroupingMetadataValues").is(":visible") && $("select#plotGroupingMetadataValues").val() == null) {
		alert("You must select some individuals to show this series");
		$("input#chartVCFSeries_" + fieldName).prop("checked", false);
		return;
	}

	$('.showHideSeriesBox').prop('disabled', true);
	if (isChecked) {
		addMetadataSeries(localmin, localmax, fieldName, colorIndex);
		chart.series.forEach(function(element) {
			if (element.name == fieldName) {
				element.yAxis.update({
					visible: true
				});
			}
		})
	}
	else {
		chart.series.forEach(function(element) {
			if (element.name == "Average " + fieldName) {
				chart.get(fieldName).remove();
			}
		});
		$('.showHideSeriesBox').prop('disabled', false);
	}
}

/** @return the numbers of SNPs and transversions of the displayed Ts/Tv chart, per interval and in total */
function getTsTvTotals() {
	const snps = chartJsonKeys.map(key => displayedChartResult[1][key] || 0), transversions = chartJsonKeys.map(key => displayedChartResult[2][key] || 0);
	return { snpsPerInterval: snps, transversionsPerInterval: transversions, snps: snps.reduce((a, b) => a + b, 0), transversions: transversions.reduce((a, b) => a + b, 0) };
}

/**
 * @return the minimum number of transversions for an interval's Ts/Tv ratio not to be faded: the ratio's relative uncertainty being about
 * sqrt(1/Ts + 1/Tv), it mostly depends on transversions, the fewer ones, so that this threshold means the same whatever the SNP density
 */
function getTsTvMinTransversions() {
	const minTransversions = parseInt($("#tsTvMinTransversions").val());
	return isNaN(minTransversions) || minTransversions < 1 ? 1 : minTransversions;
}

/** @return the Ts/Tv ratio series' points, faded for intervals holding too few transversions for their ratio to be reliable, and holding transition and transversion counts for the tooltip */
function buildTsTvRatioData(ratios) {
	const minTransversions = getTsTvMinTransversions();
	const counts = getTsTvTotals(), fadedColor = Highcharts.color(colorTab[0]).setOpacity(.2).get();
	return ratios.map((y, i) => ({ y: y, ts: counts.snpsPerInterval[i] - counts.transversionsPerInterval[i], tv: counts.transversionsPerInterval[i], color: counts.transversionsPerInterval[i] < minTransversions ? fadedColor : undefined }));
}

/** Applies a new minimum transversion count to the displayed Ts/Tv chart: re-fades the ratio series */
function applyTsTvFading() {
	if (chart === null || currentChartType != "tstv" || !Array.isArray(displayedChartResult) || displayedChartResult.length < 3)
		return;
	const ratioSeries = chart.series.find(s => s.name == chartTypes.get(currentChartType).series[0].name);
	if (ratioSeries !== undefined)
		ratioSeries.setData(buildTsTvRatioData(ratioSeries.yData), true, false, false);
}

function displayOrHideThreshold(isChecked) {
	if (chart === null)
		return;

	const chartInfo = chartTypes.get(currentChartType);
	if (isChecked) {
		const threshold = parseFloat($("#fstThreshold").val());
		chart.addSeries({
			id: "threshold",
			name: "Threshold",
			marker: { enabled: false },
			lineWidth: 0.5,
			color: "#CC0000",
			data: chartJsonKeys.map(val => threshold),
			yAxis: chartInfo.series[0].name,
		}, true);
	}
	else {
		const series = chart.get("threshold");
		if (series !== undefined) series.remove();
	}
}

function changeIntervalCount() {
	let tempValue = parseInt($('#intervalCount').val());
	if (isNaN(tempValue))
		$("#intervalCount").val(5000);
	else if (tempValue > 5000)
		$("#intervalCount").val(5000);
	else if (tempValue < 50)
		$("#intervalCount").val(50);
}

function setFstThreshold() {
	const threshold = parseFloat($("#fstThreshold").val());
	const series = chart.get("threshold");
	if (series !== undefined) {
		series.setData(chartJsonKeys.map(val => threshold), true, true);
	}
}

function updateAvailableGroups() {
	const option = $("#plotGroupingSelectionMode").val();
	let fieldValues = new Set();
	const groupSelect = $("select#plotGroupingMetadataValues");
	if (option != "__") {
		let selectedIndividuals = getSelectedIndividuals();
		$.ajax({
			url: ($('#workWithSamples').is(':checked') ? distinctSampleMetadata : distinctIndividualMetadata) + '/' + getChartModule() + "?projIDs=" + getProjectId().map(id => id.substring(1 + id.lastIndexOf(idSep))).join(","),
			type: "POST",
			data: JSON.stringify({ "individuals": selectedIndividuals.length == 0 ? null : selectedIndividuals }),
			contentType: "application/json;charset=utf-8",
			headers: buildHeader(token, $('#assembly').val(), $('#workWithSamples').is(':checked')),
			success: function(metaDataValues) {
				if (typeof shouldShowChartGroupSelectionDesc != "undefined")
					$("#chartGroupSelectionDesc").css("visibility", shouldShowChartGroupSelectionDesc());

				if (Object.keys(metaDataValues).length > 0)
					metaDataValues[option].forEach(function(mdVal) {
						fieldValues.add(mdVal);
					});

				let selectOptions = "";
				let orderedValues = Array.from(fieldValues.values());
				orderedValues.sort();
				orderedValues.forEach(function(value) {
					selectOptions += '<option value="' + value + '">' + value + '</option>';
				});
				groupSelect.html(selectOptions);
				$("select#plotGroupingMetadataValues").find('option').prop('selected', true);
				groupSelect.change();
			}
		});
	}
	else {
		$("#chartGroupSelectionDesc").css("visibility", "hidden");
		let options = getChartIndividualGroupsBasedOnMainUISelection();
		let selectOptions = "";
		for (let key in options)
			selectOptions += '<option value="' + key + '">' + options[key] + '</option>';
		$("select#plotGroupingMetadataValues").html(selectOptions);
		if (typeof areGroupsOverlapping != "undefined" && !areGroupsOverlapping(groupSelect.val()))
			$("select#plotGroupingMetadataValues").find('option').prop('selected', true);
		groupSelect.change();
	}

}

$(document).on("ready", function() {
	$("#chartDialog").on("hidden.bs.modal", function() {
		if (dataBeingLoaded)
			abortOngoingOperation();
	});
	
	$("#chartDialog").on("shown.bs.modal", function() {	// a bit of an ugly hack to make smart multiselect gear icon re-appear at the proper location
		applyChartType();
	});

	$(window).on('beforeunload', function() {
		if (dataBeingLoaded)
			abortOngoingOperation();
	});
});