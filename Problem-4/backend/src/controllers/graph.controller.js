import * as graphService from '../services/graph.service.js';

const getValidatedQuery = (req) => req.validatedQuery || req.query;

const getOverview = async (req, res, next) => {
  try {
    const data = await graphService.getGraphOverview(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getNode = async (req, res, next) => {
  try {
    const data = await graphService.getGraphNode(
      req.user.agencyId,
      req.params.nodeId,
      req.user
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getNodeNeighbors = async (req, res, next) => {
  try {
    const data = await graphService.getGraphNodeNeighbors(
      req.user.agencyId,
      req.params.nodeId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getNodeDetails = async (req, res, next) => {
  try {
    const data = await graphService.getGraphNodeDetails(
      req.user.agencyId,
      req.params.nodeId,
      req.user
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export {
  getOverview,
  getNode,
  getNodeNeighbors,
  getNodeDetails,
};
